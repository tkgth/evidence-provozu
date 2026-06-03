export type ProvozySyncMode = "daily" | "manual";

export type StavProvozu = "Aktivni" | "Archivni";

export interface ProvozyExcelSourceRow {
  firma: string | null;
  cisloProvozu: string | null;
  nazevProvozu: string | null;
  ulice: string | null;
  mesto: string | null;
  kraj: string | null;
  psc: string | null;
  manazerProvozu: string | null;
  emailProvozu: string | null;
  mobilProvozu: string | null;
  oblastniManazer: string | null;
  financniUcetni: string | null;
  mzdovaUcetni: string | null;
  hygienik: string | null;
  icp: string | null;
  datumZahajeni: string | null;
  datumUkonceni: string | null;
}

export interface ProvozyProjectionItem extends ProvozyExcelSourceRow {
  title: string;
  sourceKey: string;
  stavProvozu: StavProvozu;
  isActive: boolean;
  searchText: string;
  sourceHash: string;
}

export interface ProvozyProjectionMeta {
  sourceWorkbook: string;
  worksheet: string;
  mode: ProvozySyncMode;
  syncedAt: string;
  total: number;
  active: number;
  created: number;
  updated: number;
  archived: number;
  skipped: number;
  errors: number;
}

export interface ProvozyProjectionPayload {
  meta: ProvozyProjectionMeta;
  items: ProvozyProjectionItem[];
}

export interface ProvozySyncSummary {
  total: number;
  active: number;
  created: number;
  updated: number;
  archived: number;
  skipped: number;
  errors: number;
}
