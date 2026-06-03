import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROVOZ_CARD_SECTIONS = [
  { key: "access", title: "Vstup a vjezd", description: "Povolení, přístupy a související evidence.", sortOrder: 10, enabled: true },
  { key: "itContact", title: "IT kontakt z provozu", description: "Lokální kontakt pro provozní eskalace.", sortOrder: 20, enabled: true },
  { key: "network", title: "Síť", description: "Plánek, popis a fotodokumentace.", sortOrder: 30, enabled: true },
  { key: "credit", title: "Kredit", description: "Dodavatel, verze a typ provozu nebo objednávky.", sortOrder: 40, enabled: true },
  { key: "creditDetails", title: "Detaily kreditu", description: "Importy, skripty, výstupy a další položky.", sortOrder: 50, enabled: true },
  { key: "creditHw", title: "Kreditní HW", description: "Umístění, kusy, periferie a fotografie.", sortOrder: 60, enabled: true },
  { key: "officeHwSw", title: "Kancelářský HW a SW", description: "Umístění, počet PC, tiskárny, vybavení a fotografie.", sortOrder: 70, enabled: true },
  { key: "other", title: "Ostatní", description: "Doplňková sekce pro další interní údaje.", sortOrder: 80, enabled: true },
];

const PROVOZ_CARD_FIELD_TYPES = ["text", "textarea", "boolean", "date", "select"];
const CARD_FIELD_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;
const PROVOZ_CARD_SECTION_ICONS = new Set(["building", "mail", "phone", "mapPin", "hash", "calendar", "image", "section", "spark", "play", "history", "shield", "settings"]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const storeDir = path.resolve(repoRoot, "data", "it-admin");
const sectionDefinitionsPath = path.join(storeDir, "IT_CardSections.json");
const fieldDefinitionsPath = path.join(storeDir, "IT_CardFieldDefinitions.json");
const cardValuesPath = path.join(storeDir, "IT_ProvozCardValues.json");

function now() {
  return new Date().toISOString();
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function ensureStoreDir() {
  await fs.mkdir(storeDir, { recursive: true });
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

function normalizeType(value) {
  return PROVOZ_CARD_FIELD_TYPES.includes(value) ? value : "text";
}

function normalizeString(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function parseDefaultValue(type, value) {
  if (type === "boolean") {
    if (typeof value === "string") {
      return value.trim().toLowerCase() === "true";
    }
    return Boolean(value);
  }
  if (type === "date") {
    const text = normalizeString(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
  }
  if (type === "select" || type === "text" || type === "textarea") {
    return normalizeString(value);
  }
  return "";
}

function parseSelectOptions(value) {
  if (Array.isArray(value)) {
    return value
      .map((entry) => ({
        value: normalizeString(entry?.value),
        label: normalizeString(entry?.label) || normalizeString(entry?.value),
      }))
      .filter((entry) => entry.value);
  }

  return normalizeString(value)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [optionValue, optionLabel] = line.split("|").map((part) => part.trim());
      return {
        value: optionValue,
        label: optionLabel || optionValue,
      };
    })
    .filter((entry) => entry.value);
}

function slugify(value) {
  return normalizeString(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function defaultFieldDefinitions() {
  return [];
}

function normalizeSectionDefinition(raw) {
  const sectionKey = normalizeString(raw?.key);
  const sortOrder = Number(raw?.sortOrder);
  if (!sectionKey) {
    const error = new Error("Section key is required.");
    error.statusCode = 400;
    throw error;
  }
  if (!Number.isInteger(sortOrder) || sortOrder < 0) {
    const error = new Error("Section sortOrder must be a non-negative integer.");
    error.statusCode = 400;
    throw error;
  }

  return {
    key: sectionKey,
    title: normalizeString(raw?.title) || sectionKey,
    description: normalizeString(raw?.description),
    sortOrder,
    enabled: raw?.enabled !== false,
    icon: PROVOZ_CARD_SECTION_ICONS.has(normalizeString(raw?.icon)) ? normalizeString(raw?.icon) : "section",
  };
}

function assertValidSectionKey(sectionKey, sections = PROVOZ_CARD_SECTIONS) {
  if (!sections.some((section) => section.key === sectionKey)) {
    const error = new Error(`Unknown sectionKey "${sectionKey}".`);
    error.statusCode = 400;
    throw error;
  }
}

function assertValidFieldKey(key) {
  if (!CARD_FIELD_KEY_RE.test(key)) {
    const error = new Error("Field key must start with a letter and contain only letters, numbers, '-' or '_'.");
    error.statusCode = 400;
    throw error;
  }
}

function assertUniqueFieldKey(definitions, key, currentId = null) {
  const duplicate = definitions.find((definition) => definition.key === key && definition.id !== currentId);
  if (duplicate) {
    const error = new Error(`Field key "${key}" already exists.`);
    error.statusCode = 409;
    throw error;
  }
}

function normalizeSelectOptionsStrict(value) {
  const options = parseSelectOptions(value);
  const seen = new Set();
  const normalized = [];
  for (const option of options) {
    if (seen.has(option.value)) {
      const error = new Error(`Duplicate select option value "${option.value}".`);
      error.statusCode = 400;
      throw error;
    }
    seen.add(option.value);
    normalized.push(option);
  }
  return normalized;
}

function normalizeDefaultValueForType(type, value, selectOptions = []) {
  if (type === "boolean") {
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (normalized === "true") return true;
      if (normalized === "false" || normalized === "") return false;
      const error = new Error("Boolean defaultValue must be true or false.");
      error.statusCode = 400;
      throw error;
    }
    return Boolean(value);
  }
  if (type === "date") {
    const text = normalizeString(value);
    if (!text) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const error = new Error("Date defaultValue must use YYYY-MM-DD.");
      error.statusCode = 400;
      throw error;
    }
    return text;
  }
  if (type === "select") {
    const text = normalizeString(value);
    if (!text) return "";
    if (!selectOptions.some((option) => option.value === text)) {
      const error = new Error(`Default value "${text}" is not listed in selectOptions.`);
      error.statusCode = 400;
      throw error;
    }
    return text;
  }
  return normalizeString(value);
}

export function sanitizeCardFieldDefinition(raw, existingId = null, existingDefinitions = [], sections = PROVOZ_CARD_SECTIONS) {
  const id = normalizeString(raw?.id) || existingId || crypto.randomUUID();
  const key = normalizeString(raw?.key) || slugify(raw?.label ?? raw?.placeholder ?? id);
  const sectionKey = normalizeString(raw?.sectionKey);
  const type = normalizeType(raw?.type);
  const enabled = raw?.enabled !== false;
  assertValidSectionKey(sectionKey, sections);
  assertValidFieldKey(key);
  assertUniqueFieldKey(existingDefinitions, key, id);
  const selectOptions = type === "select" ? normalizeSelectOptionsStrict(raw?.selectOptions) : [];
  const defaultValue = normalizeDefaultValueForType(type, raw?.defaultValue, selectOptions);
  const sortOrder = Number(raw?.sortOrder);
  if (!Number.isInteger(sortOrder) || sortOrder < 0) {
    const error = new Error("sortOrder must be a non-negative integer.");
    error.statusCode = 400;
    throw error;
  }
  return {
    id,
    key,
    sectionKey,
    label: normalizeString(raw?.label) || key,
    type,
    required: Boolean(raw?.required),
    placeholder: normalizeString(raw?.placeholder),
    helpText: normalizeString(raw?.helpText),
    sortOrder,
    enabled,
    defaultValue,
    selectOptions,
  };
}

export async function loadCardSections() {
  await ensureStoreDir();
  const raw = await readJson(sectionDefinitionsPath, PROVOZ_CARD_SECTIONS);
  const sections = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      const normalized = normalizeSectionDefinition(entry);
      const duplicate = sections.find((section) => section.key === normalized.key);
      if (duplicate) {
        const error = new Error(`Duplicate section key "${normalized.key}".`);
        error.statusCode = 409;
        throw error;
      }
      sections.push(normalized);
    }
  }
  return sections.sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key, "cs"));
}

export async function saveCardSections(sections) {
  await ensureStoreDir();
  const normalized = [];
  for (const section of Array.isArray(sections) ? sections : []) {
    const next = normalizeSectionDefinition(section);
    const duplicate = normalized.find((entry) => entry.key === next.key);
    if (duplicate) {
      const error = new Error(`Duplicate section key "${next.key}".`);
      error.statusCode = 409;
      throw error;
    }
    normalized.push(next);
  }
  await writeJson(sectionDefinitionsPath, normalized);
  return normalized;
}

function normalizeFieldValue(type, value) {
  if (type === "boolean") {
    if (typeof value === "string") {
      return value.trim().toLowerCase() === "true";
    }
    return Boolean(value);
  }
  if (type === "date") {
    const text = normalizeString(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
  }
  return normalizeString(value);
}

function coerceFieldValue(definition, rawValue) {
  if (definition.type === "boolean") {
    if (typeof rawValue === "boolean") return rawValue;
    if (typeof rawValue === "string") {
      const normalized = rawValue.trim().toLowerCase();
      if (normalized === "true") return true;
      if (normalized === "false" || normalized === "") return false;
    }
    const error = new Error(`Field "${definition.key}" expects a boolean value.`);
    error.statusCode = 400;
    throw error;
  }

  if (definition.type === "date") {
    const text = normalizeString(rawValue);
    if (!text) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const error = new Error(`Field "${definition.key}" expects a date in YYYY-MM-DD format.`);
      error.statusCode = 400;
      throw error;
    }
    return text;
  }

  const text = normalizeString(rawValue);
  if (definition.type === "select") {
    if (!text) return "";
    if (!definition.selectOptions.some((option) => option.value === text)) {
      const error = new Error(`Field "${definition.key}" has an invalid select value "${text}".`);
      error.statusCode = 400;
      throw error;
    }
  }
  return text;
}

export async function loadCardDefinitions() {
  await ensureStoreDir();
  const raw = await readJson(fieldDefinitionsPath, defaultFieldDefinitions());
  const sections = await loadCardSections();
  const definitions = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      const normalized = sanitizeCardFieldDefinition(entry, entry?.id, definitions, sections);
      definitions.push(normalized);
    }
  }
  return definitions.sort((left, right) => {
    if (left.sectionKey !== right.sectionKey) {
      return left.sectionKey.localeCompare(right.sectionKey);
    }
    if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
    return left.key.localeCompare(right.key, "cs");
  });
}

export async function saveCardDefinitions(definitions) {
  await ensureStoreDir();
  const sections = await loadCardSections();
  const normalized = [];
  for (const definition of definitions) {
    const next = sanitizeCardFieldDefinition(definition, definition.id, normalized, sections);
    normalized.push(next);
  }
  await writeJson(fieldDefinitionsPath, normalized);
  return normalized;
}

export async function loadCardValues() {
  await ensureStoreDir();
  const raw = await readJson(cardValuesPath, []);
  return Array.isArray(raw) ? raw : [];
}

export async function saveCardValues(values) {
  await ensureStoreDir();
  await writeJson(cardValuesPath, values);
  return values;
}

function buildValuesMap(definitions, record) {
  const result = {};
  for (const definition of definitions) {
    const storedValue = record?.values?.[definition.key];
    if (storedValue === undefined || storedValue === null || storedValue === "") {
      result[definition.key] = definition.defaultValue;
      continue;
    }
    result[definition.key] = normalizeFieldValue(definition.type, storedValue);
  }
  return result;
}

function sortCardAttachments(attachments) {
  return [...attachments].sort((left, right) => {
    if (left.sectionKey !== right.sectionKey) {
      return String(left.sectionKey).localeCompare(String(right.sectionKey));
    }
    if ((left.fieldKey ?? "") !== (right.fieldKey ?? "")) {
      return String(left.fieldKey ?? "").localeCompare(String(right.fieldKey ?? ""));
    }
    return String(right.uploadedAt ?? "").localeCompare(String(left.uploadedAt ?? ""));
  });
}

function isFilledValue(value) {
  if (typeof value === "string") return value.trim().length > 0;
  return value !== null && value !== undefined;
}

function getSectionStatus(totalRequired, filledRequired, hasAnyFilled) {
  if (!hasAnyFilled) return "prázdná";
  if (totalRequired === 0) return "rozpracováno";
  if (filledRequired >= totalRequired) return "hotovo";
  return "rozpracováno";
}

export function sortCardSections(sections) {
  return [...sections].sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key, "cs"));
}

export function buildCardCompletionSummary(sections, definitions, values) {
  const visibleSections = sortCardSections(sections);
  const activeFields = definitions.filter((field) => field.enabled !== false);
  const missingRequiredFields = [];
  const sectionCompletions = [];

  for (const section of visibleSections) {
    const sectionFields = activeFields
      .filter((field) => field.sectionKey === section.key)
      .sort((left, right) => {
        if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
        return left.key.localeCompare(right.key, "cs");
      });
    const requiredFields = sectionFields.filter((field) => field.required);
    const sectionMissing = requiredFields
      .filter((field) => !isFilledValue(values?.[field.key]))
      .map((field) => ({
        key: field.key,
        label: field.label,
        sectionKey: section.key,
        sectionTitle: section.title,
      }));
    const filledRequired = requiredFields.length - sectionMissing.length;
    const hasAnyFilled = sectionFields.some((field) => isFilledValue(values?.[field.key]));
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

export function buildCardDetailResponse(sourceKey, definitions, record, attachments = [], sections = PROVOZ_CARD_SECTIONS) {
  const effectiveValues = buildValuesMap(definitions, record);
  return {
    sourceKey,
    sections: sortCardSections(sections),
    fieldDefinitions: [...definitions].sort((left, right) => {
      if (left.sectionKey !== right.sectionKey) return left.sectionKey.localeCompare(right.sectionKey);
      if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
      return left.key.localeCompare(right.key, "cs");
    }),
    values: effectiveValues,
    attachments: sortCardAttachments(attachments),
    completion: buildCardCompletionSummary(sections, definitions, effectiveValues),
    updatedAt: record?.updatedAt ?? null,
    updatedBy: record?.updatedBy ?? null,
    lastChangedFields: Array.isArray(record?.lastChangedFields) ? record.lastChangedFields : [],
  };
}

function diffFields(before, after) {
  const fields = [];
  const beforeKeys = new Set(Object.keys(before ?? {}));
  const afterKeys = new Set(Object.keys(after ?? {}));
  for (const key of new Set([...beforeKeys, ...afterKeys])) {
    if (before?.[key] !== after?.[key]) {
      fields.push(key);
    }
  }
  return fields;
}

function normalizeUpsertValues(definitions, values) {
  const next = {};
  for (const definition of definitions) {
    if (definition.enabled === false) {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(values ?? {}, definition.key)) {
      continue;
    }
    next[definition.key] = coerceFieldValue(definition, values[definition.key]);
  }
  return next;
}

export async function upsertCardValues(sourceKey, values, updatedBy, definitions) {
  const records = await loadCardValues();
  const index = records.findIndex((entry) => entry.sourceKey === sourceKey);
  const previous = index >= 0 ? records[index] : null;
  const normalizedValues = normalizeUpsertValues(definitions, values);
  const nextValues = {
    ...(previous?.values ?? {}),
    ...normalizedValues,
  };
  const changedFields = diffFields(previous?.values ?? {}, nextValues);
  if (previous && changedFields.length === 0) {
    return previous;
  }
  const record = {
    sourceKey,
    values: nextValues,
    updatedAt: now(),
    updatedBy: normalizeString(updatedBy) || "UI user",
    lastChangedFields: changedFields,
  };

  if (index >= 0) {
    records[index] = record;
  } else {
    records.unshift(record);
  }

  await saveCardValues(records);
  return record;
}

export function diffCardDefinitions(before, after) {
  const fields = [];
  const summary = [];
  const beforeMap = new Map((before ?? []).map((item) => [item.id, item]));
  const afterMap = new Map((after ?? []).map((item) => [item.id, item]));

  for (const [id, next] of afterMap.entries()) {
    const previous = beforeMap.get(id);
    if (!previous) {
      fields.push(next.key);
      summary.push(`create ${next.key}`);
      continue;
    }

    for (const key of ["key", "sectionKey", "label", "type", "required", "placeholder", "helpText", "sortOrder", "enabled", "defaultValue", "selectOptions"]) {
      const beforeValue = previous[key];
      const afterValue = next[key];
      if (JSON.stringify(beforeValue) !== JSON.stringify(afterValue)) {
        fields.push(`${next.key}.${key}`);
        summary.push(`${next.key}.${key}`);
      }
    }
  }

  return {
    changedFields: fields,
    summary: summary.length ? summary.join(", ") : "Bez změn",
  };
}
