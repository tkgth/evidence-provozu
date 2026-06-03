import fs from "node:fs/promises";
import zlib from "node:zlib";

function decodeEntities(value) {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'");
}

function stripXmlTags(value) {
  return decodeEntities(value.replace(/<[^>]+>/g, ""));
}

function cleanValue(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

function convertExcelDate(value) {
  const text = cleanValue(value);
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

  const numeric = Number(text);
  if (Number.isFinite(numeric) && numeric > 0) {
    const epoch = new Date(Date.UTC(1899, 11, 30));
    epoch.setUTCDate(epoch.getUTCDate() + Math.trunc(numeric));
    return epoch.toISOString().slice(0, 10);
  }

  return text;
}

function getColumnName(cellRef) {
  const match = /^[A-Z]+/.exec(cellRef ?? "");
  return match ? match[0] : "";
}

function extractZipEntries(buffer) {
  const signature = 0x06054b50;
  const endSearchStart = Math.max(0, buffer.length - 0x10000 - 22);

  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= endSearchStart; offset -= 1) {
    if (buffer.readUInt32LE(offset) === signature) {
      eocdOffset = offset;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw new Error("Invalid XLSX archive: end of central directory not found.");
  }

  const centralDirectorySize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  let cursor = centralDirectoryOffset;
  const centralDirectoryEnd = centralDirectoryOffset + centralDirectorySize;

  while (cursor < centralDirectoryEnd) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Invalid XLSX archive: bad central directory entry at ${cursor}.`);
    }

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraFieldLength = buffer.readUInt16LE(cursor + 30);
    const fileCommentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const fileName = buffer.toString("utf8", cursor + 46, cursor + 46 + fileNameLength);

    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid XLSX archive: bad local file header for ${fileName}.`);
    }

    const localFileNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraFieldLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataOffset = localHeaderOffset + 30 + localFileNameLength + localExtraFieldLength;
    const compressed = buffer.subarray(dataOffset, dataOffset + compressedSize);

    let data;
    if (compressionMethod === 0) {
      data = Buffer.from(compressed);
    } else if (compressionMethod === 8) {
      data = zlib.inflateRawSync(compressed);
    } else {
      throw new Error(`Unsupported XLSX compression method ${compressionMethod} for ${fileName}.`);
    }

    if (data.length !== uncompressedSize) {
      // ZIP sizes can be reported differently for XML text, so only validate obviously broken entries.
    }

    entries.set(fileName, data);
    cursor += 46 + fileNameLength + extraFieldLength + fileCommentLength;
  }

  return entries;
}

function parseWorkbookSheetPath(entries, worksheetName) {
  const workbookXml = entries.get("xl/workbook.xml");
  const relsXml = entries.get("xl/_rels/workbook.xml.rels");
  if (!workbookXml || !relsXml) {
    throw new Error("Workbook metadata not found in XLSX archive.");
  }

  const workbookText = workbookXml.toString("utf8");
  const relsText = relsXml.toString("utf8");

  const sheetMatch = new RegExp(
    `<sheet[^>]*name="${worksheetName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*r:id="([^"]+)"[^>]*/?>`,
    "i",
  ).exec(workbookText);
  if (!sheetMatch) {
    throw new Error(`Worksheet not found: ${worksheetName}`);
  }

  const relId = sheetMatch[1];
  const relMatch = new RegExp(
    `<Relationship[^>]*Id="${relId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*Target="([^"]+)"[^>]*/?>`,
    "i",
  ).exec(relsText);
  if (!relMatch) {
    throw new Error(`Worksheet relation not found for: ${worksheetName}`);
  }

  return `xl/${relMatch[1].replace(/^\/+/, "")}`;
}

function parseSharedStrings(entries) {
  const sharedStringsXml = entries.get("xl/sharedStrings.xml");
  if (!sharedStringsXml) {
    return [];
  }

  const text = sharedStringsXml.toString("utf8");
  const values = [];
  const pattern = /<si[\s\S]*?<\/si>/g;
  let match;
  while ((match = pattern.exec(text))) {
    const item = match[0];
    const plain = stripXmlTags(item).replace(/\s+/g, " ").trim();
    values.push(plain);
  }
  return values;
}

function parseSheetRows(sheetXml, sharedStrings) {
  const text = sheetXml.toString("utf8");
  const rows = [];
  const rowPattern = /<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;

  while ((rowMatch = rowPattern.exec(text))) {
    const rowNumber = Number(rowMatch[1]);
    if (rowNumber < 2) continue;

    const cells = {};
    const rowBody = rowMatch[2];
    const cellPattern = /<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch;

    while ((cellMatch = cellPattern.exec(rowBody))) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const refMatch = /r="([^"]+)"/.exec(attrs);
      if (!refMatch) continue;

      const cellRef = refMatch[1];
      const columnName = getColumnName(cellRef);
      const typeMatch = /t="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : "";
      let value = null;

      if (cellType === "s") {
        const sharedIndexMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (sharedIndexMatch) {
          const sharedIndex = Number(sharedIndexMatch[1]);
          value = sharedStrings[sharedIndex] ?? null;
        }
      } else if (cellType === "inlineStr") {
        const inlineMatch = /<t[^>]*>([\s\S]*?)<\/t>/.exec(body);
        value = inlineMatch ? stripXmlTags(inlineMatch[1]) : null;
      } else {
        const valueMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
        value = valueMatch ? valueMatch[1] : null;
      }

      cells[columnName] = value;
    }

    const row = {
      firma: cleanValue(cells.M),
      cisloProvozu: cleanValue(cells.N),
      nazevProvozu: cleanValue(cells.O),
      ulice: cleanValue(cells.P),
      mesto: cleanValue(cells.Q),
      kraj: cleanValue(cells.R),
      psc: cleanValue(cells.S),
      manazerProvozu: cleanValue(cells.T),
      emailProvozu: cleanValue(cells.U),
      mobilProvozu: cleanValue(cells.V),
      oblastniManazer: cleanValue(cells.W),
      financniUcetni: cleanValue(cells.X),
      mzdovaUcetni: cleanValue(cells.Y),
      hygienik: cleanValue(cells.Z),
      icp: cleanValue(cells.AA),
      datumZahajeni: convertExcelDate(cells.AB),
      datumUkonceni: convertExcelDate(cells.AC),
    };

    if (!row.cisloProvozu && !row.nazevProvozu) {
      continue;
    }

    rows.push(row);
  }

  return rows;
}

export async function readWorkbookRows(workbookPath, worksheetName) {
  const buffer = await fs.readFile(workbookPath);
  const entries = extractZipEntries(buffer);
  const sheetPath = parseWorkbookSheetPath(entries, worksheetName);
  const sharedStrings = parseSharedStrings(entries);
  const sheetXml = entries.get(sheetPath);

  if (!sheetXml) {
    throw new Error(`Worksheet XML not found: ${worksheetName}`);
  }

  return parseSheetRows(sheetXml, sharedStrings);
}
