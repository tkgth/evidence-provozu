import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const storeDir = path.resolve(repoRoot, "data", "it-admin");
const attachmentsPath = path.join(storeDir, "IT_ProvozCardAttachments.json");
const attachmentFilesDir = path.join(storeDir, "attachments");
const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES = new Map([
  ["application/pdf", ["pdf"]],
  ["image/jpeg", ["jpg", "jpeg"]],
  ["image/png", ["png"]],
  ["image/webp", ["webp"]],
  ["text/plain", ["txt"]],
  [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ["docx"],
  ],
  [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ["xlsx"],
  ],
]);

function now() {
  return new Date().toISOString();
}

function normalizeString(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function normalizeMimeType(value) {
  return normalizeString(value).toLowerCase();
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

async function ensureStoreDir() {
  await fs.mkdir(storeDir, { recursive: true });
  await fs.mkdir(attachmentFilesDir, { recursive: true });
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sanitizeFileName(fileName) {
  const normalized = normalizeString(fileName)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized || "attachment.bin";
}

function isUnsafeDisplayName(fileName) {
  const text = normalizeString(fileName);
  if (!text) return true;
  if (text.includes("/") || text.includes("\\") || text.includes("\0")) return true;
  if (text.startsWith(".") || text.endsWith(".")) return true;
  if (text.length > 180) return true;
  if (/[<>:"|?*\u0000-\u001F]/.test(text)) return true;
  const reserved = new Set([
    "con",
    "prn",
    "aux",
    "nul",
    "com1",
    "com2",
    "com3",
    "com4",
    "com5",
    "com6",
    "com7",
    "com8",
    "com9",
    "lpt1",
    "lpt2",
    "lpt3",
    "lpt4",
    "lpt5",
    "lpt6",
    "lpt7",
    "lpt8",
    "lpt9",
  ]);
  return reserved.has(text.toLowerCase());
}

function splitFileName(fileName) {
  const safeDisplayName = normalizeString(fileName);
  const extension = path.extname(safeDisplayName).replace(/^\./, "").toLowerCase();
  return {
    displayName: safeDisplayName,
    extension,
  };
}

function assertAttachmentTypeAllowed(fileName, mimeType, size) {
  const normalizedMimeType = normalizeMimeType(mimeType);
  const { displayName, extension } = splitFileName(fileName);
  if (isUnsafeDisplayName(displayName)) {
    const error = new Error("Attachment file name is not allowed.");
    error.statusCode = 400;
    throw error;
  }
  if (!ALLOWED_ATTACHMENT_TYPES.has(normalizedMimeType)) {
    const error = new Error("Attachment file type is not allowed.");
    error.statusCode = 400;
    throw error;
  }
  if (!extension || !ALLOWED_ATTACHMENT_TYPES.get(normalizedMimeType).includes(extension)) {
    const error = new Error("Attachment file name extension does not match the declared file type.");
    error.statusCode = 400;
    throw error;
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_ATTACHMENT_SIZE_BYTES) {
    const error = new Error("Attachment size is not allowed.");
    error.statusCode = 400;
    throw error;
  }
}

function assertValidSectionKey(sectionKey) {
  if (!sectionKey) {
    const error = new Error("Unknown sectionKey \"\".");
    error.statusCode = 400;
    throw error;
  }
}

function normalizeFieldKey(value) {
  const text = normalizeString(value);
  return text ? text : null;
}

function attachmentStorageName(id, fileName, mimeType) {
  const extension = path.extname(sanitizeFileName(fileName)).replace(/^\./, "").toLowerCase();
  const allowedExtensions = ALLOWED_ATTACHMENT_TYPES.get(normalizeMimeType(mimeType)) ?? [];
  const resolvedExtension = allowedExtensions.includes(extension) ? extension : allowedExtensions[0] ?? "";
  return resolvedExtension ? `${id}.${resolvedExtension}` : id;
}

function attachmentFilePath(record) {
  return path.join(attachmentFilesDir, record.storageName);
}

function normalizeAttachmentRecord(raw) {
  const sectionKey = normalizeString(raw?.sectionKey);
  assertValidSectionKey(sectionKey);
  return {
    id: normalizeString(raw?.id) || crypto.randomUUID(),
    sourceKey: normalizeString(raw?.sourceKey),
    sectionKey,
    fieldKey: normalizeFieldKey(raw?.fieldKey),
    fileName: normalizeString(raw?.fileName) || "attachment.bin",
    mimeType: normalizeString(raw?.mimeType) || "application/octet-stream",
    size: Math.max(0, Number(raw?.size) || 0),
    uploadedAt: normalizeString(raw?.uploadedAt) || now(),
    uploadedBy: normalizeString(raw?.uploadedBy) || "UI user",
    storageName: normalizeString(raw?.storageName) || attachmentStorageName(raw?.id, raw?.fileName, raw?.mimeType),
  };
}

export async function loadAttachments() {
  await ensureStoreDir();
  const raw = await readJson(attachmentsPath, []);
  if (!Array.isArray(raw)) return [];
  const normalized = [];
  for (const entry of raw) {
    if (!isObject(entry)) continue;
    try {
      normalized.push(normalizeAttachmentRecord(entry));
    } catch {
      continue;
    }
  }
  return normalized.sort((left, right) => String(right.uploadedAt).localeCompare(String(left.uploadedAt)));
}

export async function saveAttachments(attachments) {
  await ensureStoreDir();
  const normalized = Array.isArray(attachments) ? attachments.map((entry) => normalizeAttachmentRecord(entry)) : [];
  await writeJson(attachmentsPath, normalized);
  return normalized;
}

function base64ToBuffer(value) {
  const text = normalizeString(value);
  if (!text) return Buffer.alloc(0);
  return Buffer.from(text, "base64");
}

export async function storeAttachments(sourceKey, uploads, uploadedBy) {
  const existing = await loadAttachments();
  const nextAttachments = [...existing];
  const created = [];
  const writtenFiles = [];
  const actor = normalizeString(uploadedBy) || "UI user";

  try {
    for (const upload of Array.isArray(uploads) ? uploads : []) {
      const id = crypto.randomUUID();
      const fileName = normalizeString(upload?.fileName) || "attachment.bin";
      const mimeType = normalizeMimeType(upload?.mimeType) || "application/octet-stream";
      const size = Number(upload?.size) || 0;
      assertAttachmentTypeAllowed(fileName, mimeType, size);
      const record = normalizeAttachmentRecord({
        id,
        sourceKey,
        sectionKey: upload?.sectionKey,
        fieldKey: upload?.fieldKey ?? null,
        fileName,
        mimeType,
        size,
        uploadedAt: now(),
        uploadedBy: actor,
        storageName: attachmentStorageName(id, fileName, mimeType),
      });

      const buffer = base64ToBuffer(upload?.contentBase64);
      if (buffer.byteLength !== size) {
        const error = new Error("Attachment size does not match the uploaded content.");
        error.statusCode = 400;
        throw error;
      }
      await fs.writeFile(attachmentFilePath(record), buffer);
      writtenFiles.push(record.storageName);
      created.push(record);
      nextAttachments.push(record);
    }
    await saveAttachments(nextAttachments);
    return created;
  } catch (error) {
    await Promise.all(
      writtenFiles.map((name) => fs.rm(path.join(attachmentFilesDir, name), { force: true }).catch(() => {})),
    );
    throw error;
  }
}

export async function deleteAttachment(sourceKey, attachmentId) {
  const attachments = await loadAttachments();
  const index = attachments.findIndex((entry) => entry.sourceKey === sourceKey && entry.id === attachmentId);
  if (index < 0) return null;

  const [removed] = attachments.splice(index, 1);
  await fs.rm(attachmentFilePath(removed), { force: true });
  await saveAttachments(attachments);
  return removed;
}

export async function readAttachmentBuffer(sourceKey, attachmentId) {
  const attachments = await loadAttachments();
  const record = attachments.find((entry) => entry.sourceKey === sourceKey && entry.id === attachmentId) ?? null;
  if (!record) return null;
  const buffer = await fs.readFile(attachmentFilePath(record));
  return { record, buffer };
}

export async function loadAttachmentsForSource(sourceKey) {
  const attachments = await loadAttachments();
  return attachments.filter((entry) => entry.sourceKey === sourceKey).map(({ storageName, ...publicRecord }) => publicRecord);
}
