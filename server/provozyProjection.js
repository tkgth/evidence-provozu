import crypto from "node:crypto";

function readValue(source, ...keys) {
  if (!source || typeof source !== "object") return null;
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) {
      const value = source[key];
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed.length) return trimmed;
        continue;
      }
      return value;
    }
  }
  return null;
}

export function normalizeText(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildTitle(row) {
  return [row.cisloProvozu, row.nazevProvozu].filter(Boolean).join(" - ");
}

export function buildSourceKey(row) {
  const cislo = normalizeText(row.cisloProvozu);
  const icp = normalizeText(row.icp);
  const nazev = normalizeText(row.nazevProvozu);
  const ulice = normalizeText(row.ulice);
  const psc = normalizeText(row.psc);
  const mesto = normalizeText(row.mesto);

  if (cislo && icp) return `cislo:${cislo}|icp:${icp}`;
  if (cislo && nazev && psc) return `cislo:${cislo}|nazev:${nazev}|psc:${psc}`;
  if (cislo && nazev && ulice) return `cislo:${cislo}|nazev:${nazev}|ulice:${ulice}`;
  if (cislo && nazev && mesto) return `cislo:${cislo}|nazev:${nazev}|mesto:${mesto}`;
  return [cislo, nazev, ulice, mesto, psc, icp].filter(Boolean).join("|");
}

export function deriveStavProvozu(datumUkonceni, today = new Date()) {
  if (!datumUkonceni) return "Aktivni";
  const parsed = new Date(`${datumUkonceni}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return "Aktivni";
  const normalizedToday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  return parsed.getTime() <= normalizedToday.getTime() ? "Archivni" : "Aktivni";
}

export function buildSearchText(row, stavProvozu) {
  return [
    buildTitle(row),
    row.firma,
    row.cisloProvozu,
    row.nazevProvozu,
    row.ulice,
    row.mesto,
    row.kraj,
    row.psc,
    row.manazerProvozu,
    row.emailProvozu,
    row.mobilProvozu,
    row.oblastniManazer,
    row.financniUcetni,
    row.mzdovaUcetni,
    row.hygienik,
    row.icp,
    stavProvozu,
  ]
    .map((value) => normalizeText(value))
    .filter(Boolean)
    .join(" ");
}

export function buildSourceSignature(row) {
  return [
    row.firma,
    row.cisloProvozu,
    row.nazevProvozu,
    row.ulice,
    row.mesto,
    row.kraj,
    row.psc,
    row.manazerProvozu,
    row.emailProvozu,
    row.mobilProvozu,
    row.oblastniManazer,
    row.financniUcetni,
    row.mzdovaUcetni,
    row.hygienik,
    row.icp,
    row.datumZahajeni,
    row.datumUkonceni,
  ]
    .map((value) => normalizeText(value))
    .join("|");
}

export function buildProjectionCompareSignature(item) {
  return [
    item.title,
    item.sourceKey,
    item.firma,
    item.cisloProvozu,
    item.nazevProvozu,
    item.ulice,
    item.mesto,
    item.kraj,
    item.psc,
    item.manazerProvozu,
    item.emailProvozu,
    item.mobilProvozu,
    item.oblastniManazer,
    item.financniUcetni,
    item.mzdovaUcetni,
    item.hygienik,
    item.icp,
    item.datumZahajeni,
    item.datumUkonceni,
    item.stavProvozu,
    String(Boolean(item.isActive)),
    item.searchText,
    item.sourceHash,
  ].join("|");
}

export function archiveMissingItem(item) {
  return {
    ...item,
    stavProvozu: "Archivni",
    isActive: false,
    searchText: [item.searchText, "archivni"].filter(Boolean).join(" "),
  };
}

export function coerceProjectionItem(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const source = raw.fields && typeof raw.fields === "object" ? raw.fields : raw;
  const item = {
    title: readValue(source, "title", "Title") ?? buildTitle(source),
    sourceKey: readValue(source, "sourceKey", "SourceKey") ?? "",
    firma: readValue(source, "firma", "Firma"),
    cisloProvozu: readValue(source, "cisloProvozu", "CisloProvozu"),
    nazevProvozu: readValue(source, "nazevProvozu", "NazevProvozu"),
    ulice: readValue(source, "ulice", "Ulice"),
    mesto: readValue(source, "mesto", "Mesto"),
    kraj: readValue(source, "kraj", "Kraj"),
    psc: readValue(source, "psc", "PSC"),
    manazerProvozu: readValue(source, "manazerProvozu", "ManazerProvozu"),
    emailProvozu: readValue(source, "emailProvozu", "EmailProvozu"),
    mobilProvozu: readValue(source, "mobilProvozu", "MobilProvozu"),
    oblastniManazer: readValue(source, "oblastniManazer", "OblastniManazer"),
    financniUcetni: readValue(source, "financniUcetni", "FinancniUcetni"),
    mzdovaUcetni: readValue(source, "mzdovaUcetni", "MzdovaUcetni"),
    hygienik: readValue(source, "hygienik", "Hygienik"),
    icp: readValue(source, "icp", "ICP"),
    datumZahajeni: readValue(source, "datumZahajeni", "DatumZahajeni"),
    datumUkonceni: readValue(source, "datumUkonceni", "DatumUkonceni"),
    stavProvozu: readValue(source, "stavProvozu", "StavProvozu") ?? "Aktivni",
    isActive: Boolean(readValue(source, "isActive", "IsActive")),
    searchText: readValue(source, "searchText", "SearchText") ?? "",
    sourceHash: readValue(source, "sourceHash", "SourceHash") ?? "",
  };

  if (!item.sourceKey) {
    return null;
  }

  return item;
}

export function projectionItemToGraphFields(item) {
  return {
    Title: item.title ?? buildTitle(item),
    SourceKey: item.sourceKey,
    Firma: item.firma ?? "",
    CisloProvozu: item.cisloProvozu ?? "",
    NazevProvozu: item.nazevProvozu ?? "",
    Ulice: item.ulice ?? "",
    Mesto: item.mesto ?? "",
    Kraj: item.kraj ?? "",
    PSC: item.psc ?? "",
    ManazerProvozu: item.manazerProvozu ?? "",
    EmailProvozu: item.emailProvozu ?? "",
    MobilProvozu: item.mobilProvozu ?? "",
    OblastniManazer: item.oblastniManazer ?? "",
    FinancniUcetni: item.financniUcetni ?? "",
    MzdovaUcetni: item.mzdovaUcetni ?? "",
    Hygienik: item.hygienik ?? "",
    ICP: item.icp ?? "",
    DatumZahajeni: item.datumZahajeni ?? null,
    DatumUkonceni: item.datumUkonceni ?? null,
    StavProvozu: item.stavProvozu ?? "Aktivni",
    IsActive: Boolean(item.isActive),
    SearchText: item.searchText ?? "",
    SourceHash: item.sourceHash ?? "",
  };
}

export function projectSourceRowToProjectionItem(item) {
  const stavProvozu = deriveStavProvozu(item.datumUkonceni);
  return {
    ...item,
    title: buildTitle(item),
    sourceKey: buildSourceKey(item),
    stavProvozu,
    isActive: stavProvozu === "Aktivni",
    searchText: buildSearchText(item, stavProvozu),
    sourceHash: crypto.createHash("sha256").update(buildSourceSignature(item), "utf8").digest("hex"),
  };
}

export function syncProjection(sourceItems, existingItems, metaBase) {
  const existingByKey = new Map((existingItems ?? []).map((item) => [item.sourceKey, item]));
  const seen = new Set();
  const items = [];

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let archived = 0;
  let errors = 0;

  for (const raw of sourceItems ?? []) {
    const sourceItem = coerceProjectionItem(raw);
    if (!sourceItem) {
      errors += 1;
      continue;
    }

    if (seen.has(sourceItem.sourceKey)) {
      errors += 1;
      continue;
    }

    seen.add(sourceItem.sourceKey);
    const previous = existingByKey.get(sourceItem.sourceKey);
    const current = projectSourceRowToProjectionItem(sourceItem);

    if (!previous) {
      created += 1;
      items.push(current);
      continue;
    }

    if (buildProjectionCompareSignature(previous) === buildProjectionCompareSignature(current)) {
      skipped += 1;
      items.push(previous);
      continue;
    }

    updated += 1;
    items.push(current);
  }

  for (const previous of existingItems ?? []) {
    if (seen.has(previous.sourceKey)) continue;
    archived += 1;
    items.push(archiveMissingItem(previous));
  }

  items.sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
  const active = items.filter((item) => item.isActive).length;
  const summary = { total: items.length, active, created, updated, archived, skipped, errors };

  return {
    payload: {
      meta: {
        ...metaBase,
        total: summary.total,
        active: summary.active,
        created,
        updated,
        archived,
        skipped,
        errors,
      },
      items,
    },
    summary,
  };
}

export function buildProjectionPayload(items, metaBase) {
  const normalized = (items ?? [])
    .map((item) => coerceProjectionItem(item))
    .filter(Boolean)
    .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));

  const active = normalized.filter((item) => item.isActive).length;
  return {
    meta: {
      ...metaBase,
      total: normalized.length,
      active,
      created: 0,
      updated: 0,
      archived: 0,
      skipped: 0,
      errors: 0,
    },
    items: normalized,
  };
}
