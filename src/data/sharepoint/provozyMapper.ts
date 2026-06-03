import type {
  ProvozyExcelSourceRow,
  ProvozyProjectionItem,
  StavProvozu,
} from "../../core/provozyProjection";
import type { Provoz } from "../../core/types";

function trimToNull(value: unknown) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

export function normalizeText(value: string | null | undefined) {
  if (!value) return "";
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeField(value: unknown) {
  return trimToNull(value);
}

export function convertExcelDate(value: unknown) {
  const trimmed = trimToNull(value);
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    const epoch = new Date(Date.UTC(1899, 11, 30));
    epoch.setUTCDate(epoch.getUTCDate() + Math.trunc(numeric));
    return epoch.toISOString().slice(0, 10);
  }

  return trimmed;
}

export function normalizeSourceRow(row: Partial<ProvozyExcelSourceRow>): ProvozyExcelSourceRow {
  return {
    firma: normalizeField(row.firma),
    cisloProvozu: normalizeField(row.cisloProvozu),
    nazevProvozu: normalizeField(row.nazevProvozu),
    ulice: normalizeField(row.ulice),
    mesto: normalizeField(row.mesto),
    kraj: normalizeField(row.kraj),
    psc: normalizeField(row.psc),
    manazerProvozu: normalizeField(row.manazerProvozu),
    emailProvozu: normalizeField(row.emailProvozu),
    mobilProvozu: normalizeField(row.mobilProvozu),
    oblastniManazer: normalizeField(row.oblastniManazer),
    financniUcetni: normalizeField(row.financniUcetni),
    mzdovaUcetni: normalizeField(row.mzdovaUcetni),
    hygienik: normalizeField(row.hygienik),
    icp: normalizeField(row.icp),
    datumZahajeni: convertExcelDate(row.datumZahajeni),
    datumUkonceni: convertExcelDate(row.datumUkonceni),
  };
}

export function buildTitle(row: ProvozyExcelSourceRow) {
  return [row.cisloProvozu, row.nazevProvozu].filter(Boolean).join(" - ");
}

export function buildSourceKey(row: ProvozyExcelSourceRow) {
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

export function buildSourceSignature(row: ProvozyExcelSourceRow) {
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

export function deriveStavProvozu(
  datumUkonceni: string | null | undefined,
  today = new Date(),
): StavProvozu {
  if (!datumUkonceni) return "Aktivni";
  const parsed = new Date(`${datumUkonceni}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return "Aktivni";
  const normalizedToday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  return parsed.getTime() <= normalizedToday.getTime() ? "Archivni" : "Aktivni";
}

export function buildSearchText(row: ProvozyExcelSourceRow, stavProvozu: StavProvozu) {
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

export function projectProvoz(
  row: ProvozyExcelSourceRow,
  options: { sourceHash: string; today?: Date },
): ProvozyProjectionItem {
  const stavProvozu = deriveStavProvozu(row.datumUkonceni, options.today);
  return {
    ...row,
    title: buildTitle(row),
    sourceKey: buildSourceKey(row),
    stavProvozu,
    isActive: stavProvozu === "Aktivni",
    searchText: buildSearchText(row, stavProvozu),
    sourceHash: options.sourceHash,
  };
}

export function projectionItemToProvoz(item: ProvozyProjectionItem): Provoz {
  return {
    firma: item.firma ?? "",
    cisloProvozu: item.cisloProvozu ?? "",
    nazevKlientaProvozu: item.nazevProvozu ?? "",
    ulice: item.ulice ?? "",
    mesto: item.mesto ?? "",
    kraj: item.kraj ?? "",
    psc: item.psc ?? "",
    manazerProvozu: item.manazerProvozu ?? "",
    email: item.emailProvozu ?? "",
    mobil: item.mobilProvozu ?? "",
    oblastniManazer: item.oblastniManazer ?? "",
    financniUcetni: item.financniUcetni ?? "",
    mzdovaUcetni: item.mzdovaUcetni ?? "",
    hygienik: item.hygienik ?? "",
    icp: item.icp ?? "",
    datumZahajeni: item.datumZahajeni ?? null,
    datumUkonceni: item.datumUkonceni ?? null,
  };
}

export function toProjectionCompareSignature(item: ProvozyProjectionItem) {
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
    String(item.isActive),
    item.searchText,
    item.sourceHash,
  ].join("|");
}
