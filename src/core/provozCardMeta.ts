import type { DetailSectionKey } from "./types";

export type ProvozCardFieldType = "text" | "textarea" | "boolean" | "date" | "select";

export interface ProvozCardSectionDefinition {
  key: DetailSectionKey;
  title: string;
  description: string;
  sortOrder: number;
  enabled: boolean;
  icon?: string;
}

export interface ProvozCardSelectOption {
  value: string;
  label: string;
}

export type ProvozCardFieldValue = string | boolean | null;

export interface ProvozCardAttachmentMetadata {
  id: string;
  sourceKey: string;
  sectionKey: DetailSectionKey;
  fieldKey: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface ProvozCardMissingField {
  key: string;
  label: string;
  sectionKey: DetailSectionKey;
  sectionTitle: string;
}

export interface ProvozCardSectionCompletion {
  sectionKey: DetailSectionKey;
  title: string;
  totalRequired: number;
  filledRequired: number;
  status: "prázdná" | "rozpracováno" | "hotovo";
  missingRequiredFields: ProvozCardMissingField[];
}

export interface ProvozCardCompletionSummary {
  totalRequired: number;
  filledRequired: number;
  completionPercent: number;
  sections: ProvozCardSectionCompletion[];
  missingRequiredFields: ProvozCardMissingField[];
}

export interface ProvozCardFieldDefinition {
  id: string;
  key: string;
  sectionKey: DetailSectionKey;
  label: string;
  type: ProvozCardFieldType;
  required: boolean;
  placeholder: string;
  helpText: string;
  sortOrder: number;
  enabled: boolean;
  defaultValue: ProvozCardFieldValue;
  selectOptions: ProvozCardSelectOption[];
}

export interface ProvozCardValueRecord {
  sourceKey: string;
  values: Record<string, ProvozCardFieldValue>;
  updatedAt: string;
  updatedBy: string;
  lastChangedFields: string[];
}

export interface ProvozCardDetailResponse {
  sourceKey: string;
  sections: ProvozCardSectionDefinition[];
  fieldDefinitions: ProvozCardFieldDefinition[];
  values: Record<string, ProvozCardFieldValue>;
  attachments: ProvozCardAttachmentMetadata[];
  completion: ProvozCardCompletionSummary;
  updatedAt: string | null;
  updatedBy: string | null;
  lastChangedFields: string[];
}

export const PROVOZ_CARD_SECTIONS: ProvozCardSectionDefinition[] = [
  {
    key: "access",
    title: "Vstup a vjezd",
    description: "Povolení, přístupy a související evidence.",
    sortOrder: 10,
    enabled: true,
  },
  {
    key: "itContact",
    title: "IT kontakt z provozu",
    description: "Lokální kontakt pro provozní eskalace.",
    sortOrder: 20,
    enabled: true,
  },
  {
    key: "network",
    title: "Síť",
    description: "Plánek, popis a fotodokumentace.",
    sortOrder: 30,
    enabled: true,
  },
  {
    key: "credit",
    title: "Kredit",
    description: "Dodavatel, verze a typ provozu nebo objednávky.",
    sortOrder: 40,
    enabled: true,
  },
  {
    key: "creditDetails",
    title: "Detaily kreditu",
    description: "Importy, skripty, výstupy a další položky.",
    sortOrder: 50,
    enabled: true,
  },
  {
    key: "creditHw",
    title: "Kreditní HW",
    description: "Umístění, kusy, periferie a fotografie.",
    sortOrder: 60,
    enabled: true,
  },
  {
    key: "officeHwSw",
    title: "Kancelářský HW a SW",
    description: "Umístění, počet PC, tiskárny, vybavení a fotografie.",
    sortOrder: 70,
    enabled: true,
  },
  {
    key: "other",
    title: "Ostatní",
    description: "Doplňková sekce pro další interní údaje.",
    sortOrder: 80,
    enabled: true,
  },
];

export const PROVOZ_CARD_FIELD_TYPES: ProvozCardFieldType[] = ["text", "textarea", "boolean", "date", "select"];

export function sortCardSections(sections: ProvozCardSectionDefinition[]) {
  return [...sections].sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key, "cs"));
}

export function sortCardFields(fields: ProvozCardFieldDefinition[]) {
  return [...fields].sort((left, right) => {
    if (left.sectionKey !== right.sectionKey) {
      return left.sectionKey.localeCompare(right.sectionKey);
    }

    const sectionCompare = left.sortOrder - right.sortOrder;
    if (sectionCompare !== 0) return sectionCompare;
    return left.key.localeCompare(right.key, "cs");
  });
}

function isFilledValue(value: ProvozCardFieldValue) {
  if (typeof value === "string") return value.trim().length > 0;
  return value !== null && value !== undefined;
}

function getSectionStatus(totalRequired: number, filledRequired: number, hasAnyFilled: boolean) {
  if (!hasAnyFilled) return "prázdná";
  if (totalRequired === 0) return "rozpracováno";
  if (filledRequired >= totalRequired) return "hotovo";
  return "rozpracováno";
}

export function buildCardCompletionSummary(
  sections: ProvozCardSectionDefinition[],
  fieldDefinitions: ProvozCardFieldDefinition[],
  values: Record<string, ProvozCardFieldValue>,
): ProvozCardCompletionSummary {
  const visibleSections = sortCardSections(sections);
  const activeFields = fieldDefinitions.filter((field) => field.enabled);
  const missingRequiredFields: ProvozCardMissingField[] = [];
  const sectionCompletions: ProvozCardSectionCompletion[] = [];

  for (const section of visibleSections) {
    const sectionFields = activeFields
      .filter((field) => field.sectionKey === section.key)
      .sort((left, right) => {
        if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
        return left.key.localeCompare(right.key, "cs");
      });
    const requiredFields = sectionFields.filter((field) => field.required);
    const sectionMissing = requiredFields
      .filter((field) => !isFilledValue(values[field.key]))
      .map((field) => ({
        key: field.key,
        label: field.label,
        sectionKey: section.key,
        sectionTitle: section.title,
      }));
    const filledRequired = requiredFields.length - sectionMissing.length;
    const hasAnyFilled = sectionFields.some((field) => isFilledValue(values[field.key]));
    const status = getSectionStatus(requiredFields.length, filledRequired, hasAnyFilled);

    missingRequiredFields.push(...sectionMissing);
    sectionCompletions.push({
      sectionKey: section.key,
      title: section.title,
      totalRequired: requiredFields.length,
      filledRequired,
      status,
      missingRequiredFields: sectionMissing,
    });
  }

  const totalRequired = sectionCompletions.reduce((sum, section) => sum + section.totalRequired, 0);
  const filledRequired = sectionCompletions.reduce((sum, section) => sum + section.filledRequired, 0);

  return {
    totalRequired,
    filledRequired,
    completionPercent: totalRequired === 0 ? 100 : Math.round((filledRequired / totalRequired) * 100),
    sections: sectionCompletions,
    missingRequiredFields,
  };
}

export function sortCardAttachments(attachments: ProvozCardAttachmentMetadata[]) {
  return [...attachments].sort((left, right) => {
    if (left.sectionKey !== right.sectionKey) {
      return left.sectionKey.localeCompare(right.sectionKey);
    }
    if ((left.fieldKey ?? "") !== (right.fieldKey ?? "")) {
      return String(left.fieldKey ?? "").localeCompare(String(right.fieldKey ?? ""));
    }
    return String(right.uploadedAt ?? "").localeCompare(String(left.uploadedAt ?? ""));
  });
}
