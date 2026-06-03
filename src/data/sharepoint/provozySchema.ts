export type SharePointFieldType = "Single line of text" | "Yes/No" | "Date only" | "Multiple lines of text";

export interface SharePointFieldDefinition {
  type: SharePointFieldType;
  indexed?: boolean;
  unique?: boolean;
  readOnly?: boolean;
}

export const PROVOZY_LIST_FIELDS: Record<string, SharePointFieldDefinition> = {
  Title: { type: "Single line of text" },
  SourceKey: { type: "Single line of text", indexed: true, unique: true, readOnly: true },
  Firma: { type: "Single line of text", indexed: true },
  CisloProvozu: { type: "Single line of text", indexed: true },
  NazevProvozu: { type: "Single line of text" },
  Ulice: { type: "Single line of text" },
  Mesto: { type: "Single line of text" },
  Kraj: { type: "Single line of text", indexed: true },
  PSC: { type: "Single line of text" },
  ManazerProvozu: { type: "Single line of text" },
  EmailProvozu: { type: "Single line of text" },
  MobilProvozu: { type: "Single line of text" },
  OblastniManazer: { type: "Single line of text" },
  FinancniUcetni: { type: "Single line of text" },
  MzdovaUcetni: { type: "Single line of text" },
  Hygienik: { type: "Single line of text" },
  ICP: { type: "Single line of text" },
  DatumZahajeni: { type: "Date only" },
  DatumUkonceni: { type: "Date only" },
  StavProvozu: { type: "Single line of text" },
  IsActive: { type: "Yes/No", indexed: true },
  SearchText: { type: "Multiple lines of text" },
  SourceHash: { type: "Single line of text", indexed: true },
};
