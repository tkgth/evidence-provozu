import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildProjectionPayload, syncProjection } from "./provozyProjection.js";
import {
  buildCardDetailResponse,
  diffCardDefinitions,
  PROVOZ_CARD_SECTIONS,
  loadCardDefinitions,
  loadCardSections,
  loadCardValues,
  saveCardDefinitions,
  saveCardSections,
  saveCardValues,
  sanitizeCardFieldDefinition,
  upsertCardValues,
} from "./provozCardStore.js";
import {
  deleteAttachment,
  loadAttachments,
  loadAttachmentsForSource,
  readAttachmentBuffer,
  storeAttachments,
  saveAttachments,
} from "./provozAttachmentStore.js";
import {
  deleteGalleryPhoto,
  loadGalleryForSource,
  readGalleryBuffer,
  storeGalleryPhotos,
  updateGalleryPhoto,
} from "./provozGalleryStore.js";
import { readWorkbookRows } from "./xlsxReader.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const projectionPath = path.resolve(repoRoot, "assets", "mock", "provozy.projection.json");
const storeDir = path.resolve(repoRoot, "data", "it-admin");
const configPath = path.join(storeDir, "IT_AppConfig.json");
const syncRunsPath = path.join(storeDir, "IT_SyncRuns.json");
const syncLogsPath = path.join(storeDir, "IT_SyncRunLogs.json");
const auditPath = path.join(storeDir, "IT_AdminAudit.json");
const workbookFallback = process.env.PROVOZY_SOURCE_WORKBOOK_PATH?.trim() || path.resolve(repoRoot, "..", "Kontakty GTH Česká republika – kopie.xlsx");

const serverPort = Number(process.env.IT_ADMIN_API_PORT ?? 8790);

function now() {
  return new Date().toISOString();
}

function toSafeErrorMessage(error) {
  if (error instanceof Error) {
    return error.message;
  }
  return "Unknown error";
}

function toErrorStatus(error) {
  return typeof error?.statusCode === "number" ? error.statusCode : 500;
}

function normalizeString(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function redactWorkbookReference(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";

  if (!/^https?:\/\//i.test(text) && !/^file:\/\//i.test(text)) {
    return text;
  }

  try {
    const parsed = new URL(text);
    parsed.search = "";
    parsed.hash = "";
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return text;
  }
}

function sanitizeConfigDraft(raw) {
  const sourceWorkbook = String(raw?.sourceWorkbook ?? "").trim();
  const provider = raw?.provider === "sharepoint" ? "sharepoint" : "mock";
  const syncMode = raw?.syncMode === "daily" ? "daily" : "manual";
  const worksheetName = String(raw?.worksheetName ?? "").trim() || "GTH Provozy";
  const runtimeFlags = {
    allowManualSync: Boolean(raw?.runtimeFlags?.allowManualSync),
    enableDetailedLogs: Boolean(raw?.runtimeFlags?.enableDetailedLogs),
    dryRun: Boolean(raw?.runtimeFlags?.dryRun),
  };
  const housekeeping = {
    syncRunRetentionDays: Math.max(1, Number(raw?.housekeeping?.syncRunRetentionDays) || 90),
    syncLogRetentionDays: Math.max(1, Number(raw?.housekeeping?.syncLogRetentionDays) || 30),
    maxLogsPerRun: Math.max(1, Number(raw?.housekeeping?.maxLogsPerRun) || 20),
  };

  return {
    sourceWorkbook: sourceWorkbook || workbookFallback,
    provider,
    syncMode,
    worksheetName,
    runtimeFlags,
    housekeeping,
  };
}

function snapshotConfigForAudit(config) {
  return {
    sourceWorkbook: redactWorkbookReference(config.sourceWorkbook),
    provider: config.provider,
    syncMode: config.syncMode,
    worksheetName: config.worksheetName,
    runtimeFlags: config.runtimeFlags,
    housekeeping: config.housekeeping,
  };
}

function defaultConfig() {
  const sourceWorkbook = workbookFallback;
  return {
    id: "default",
    sourceWorkbook,
    provider: "mock",
    syncMode: "manual",
    worksheetName: "GTH Provozy",
    runtimeFlags: {
      allowManualSync: true,
      enableDetailedLogs: false,
      dryRun: false,
    },
    housekeeping: {
      syncRunRetentionDays: 90,
      syncLogRetentionDays: 30,
      maxLogsPerRun: 20,
    },
    updatedAt: now(),
    updatedBy: "system",
  };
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

async function readProjectionPayload() {
  return readJson(
    projectionPath,
    buildProjectionPayload([], {
      sourceWorkbook: redactWorkbookReference(workbookFallback),
      worksheet: "GTH Provozy",
      mode: "manual",
      syncedAt: now(),
    }),
  );
}

async function loadState() {
  await ensureStoreDir();
  const config = sanitizeConfigDraft(await readJson(configPath, defaultConfig()));
  const syncRuns = await readJson(syncRunsPath, []);
  const syncRunLogs = await readJson(syncLogsPath, []);
  const adminAudit = await readJson(auditPath, []);
  const cardSections = await loadCardSections();
  const cardFieldDefinitions = await loadCardDefinitions();
  return {
    config: {
      id: "default",
      ...config,
      updatedAt: (await readJson(configPath, defaultConfig())).updatedAt ?? now(),
      updatedBy: (await readJson(configPath, defaultConfig())).updatedBy ?? "system",
    },
    syncRuns: Array.isArray(syncRuns) ? syncRuns : [],
    syncRunLogs: Array.isArray(syncRunLogs) ? syncRunLogs : [],
    adminAudit: Array.isArray(adminAudit) ? adminAudit : [],
    cardSections,
    cardFieldDefinitions,
  };
}

async function saveState(state) {
  await ensureStoreDir();
  await writeJson(configPath, state.config);
  await writeJson(syncRunsPath, state.syncRuns);
  await writeJson(syncLogsPath, state.syncRunLogs);
  await writeJson(auditPath, state.adminAudit);
  if (state.cardSections) {
    await saveCardSections(state.cardSections);
  }
  if (state.cardFieldDefinitions) {
    await saveCardDefinitions(state.cardFieldDefinitions);
  }
}

function sortDescByDate(items, key) {
  return [...items].sort((left, right) => String(right[key] ?? "").localeCompare(String(left[key] ?? "")));
}

function pruneState(state) {
  const retentionRunsMs = state.config.housekeeping.syncRunRetentionDays * 24 * 60 * 60 * 1000;
  const retentionLogsMs = state.config.housekeeping.syncLogRetentionDays * 24 * 60 * 60 * 1000;
  const cutoffRuns = Date.now() - retentionRunsMs;
  const cutoffLogs = Date.now() - retentionLogsMs;

  const filteredRuns = state.syncRuns.filter((run) => {
    const stamp = new Date(run.finishedAt ?? run.startedAt ?? 0).getTime();
    return Number.isFinite(stamp) ? stamp >= cutoffRuns : true;
  });

  const keptRunIds = new Set(filteredRuns.map((run) => run.id));
  const filteredLogs = state.syncRunLogs.filter((log) => {
    if (!keptRunIds.has(log.runId)) return false;
    const stamp = new Date(log.timestamp ?? 0).getTime();
    return Number.isFinite(stamp) ? stamp >= cutoffLogs : true;
  });

  const limitedLogs = [];
  const perRunCounts = new Map();
  for (let index = filteredLogs.length - 1; index >= 0; index -= 1) {
    const log = filteredLogs[index];
    const count = perRunCounts.get(log.runId) ?? 0;
    if (count >= state.config.housekeeping.maxLogsPerRun) {
      continue;
    }
    perRunCounts.set(log.runId, count + 1);
    limitedLogs.push(log);
  }

  state.syncRuns = sortDescByDate(filteredRuns, "startedAt");
  state.syncRunLogs = sortDescByDate(limitedLogs.reverse(), "timestamp");
}

function diffConfig(before, after) {
  const fields = [];
  const summaryParts = [];

  function walk(beforeValue, afterValue, prefix) {
    const beforeIsObject = beforeValue && typeof beforeValue === "object" && !Array.isArray(beforeValue);
    const afterIsObject = afterValue && typeof afterValue === "object" && !Array.isArray(afterValue);

    if (beforeIsObject && afterIsObject) {
      const keys = new Set([...Object.keys(beforeValue), ...Object.keys(afterValue)]);
      for (const key of keys) {
        walk(beforeValue[key], afterValue[key], prefix ? `${prefix}.${key}` : key);
      }
      return;
    }

    if (beforeValue !== afterValue) {
      fields.push(prefix);
      summaryParts.push(`${prefix}: ${JSON.stringify(beforeValue)} → ${JSON.stringify(afterValue)}`);
    }
  }

  walk(before, after, "");
  return {
    changedFields: fields.filter(Boolean),
    summary: summaryParts.length ? summaryParts.join("; ") : "Bez změn",
  };
}

function createAuditEntry(entity, action, diff, actor = "IT admin") {
  return {
    id: crypto.randomUUID(),
    timestamp: now(),
    actor,
    entity,
    action,
    changedFields: diff.changedFields,
    summary: diff.summary,
  };
}

function createRunRecord(config) {
  return {
    id: crypto.randomUUID(),
    startedAt: now(),
    finishedAt: null,
    durationMs: null,
    triggeredBy: "manual",
    status: "running",
    provider: config.provider,
    syncMode: config.syncMode,
    sourceWorkbook: redactWorkbookReference(config.sourceWorkbook),
    worksheetName: config.worksheetName,
    summary: null,
    message: "Sync čeká na dokončení.",
  };
}

function createRunLog(runId, level, code, message, details = null) {
  return {
    id: crypto.randomUUID(),
    runId,
    timestamp: now(),
    level,
    code,
    message,
    details,
  };
}

function buildRunSummary(summary) {
  return `${summary.total} celkem, ${summary.created} nové, ${summary.updated} změn, ${summary.archived} archivováno, ${summary.skipped} beze změny, ${summary.errors} chyb`;
}

async function resolveWorkbookPath(sourceWorkbook) {
  const value = String(sourceWorkbook ?? "").trim();
  if (!value) {
    throw new Error("Source workbook is empty.");
  }

  if (/^file:\/\//i.test(value)) {
    return { kind: "file-url", value };
  }

  if (/^https?:\/\//i.test(value)) {
    return { kind: "http-url", value };
  }

  return { kind: "path", value: path.isAbsolute(value) ? value : path.resolve(repoRoot, value) };
}

async function readSourceRows(sourceWorkbook, worksheetName) {
  const resolved = await resolveWorkbookPath(sourceWorkbook);

  if (resolved.kind === "http-url") {
    const response = await fetch(resolved.value);
    if (!response.ok) {
      throw new Error(`Failed to download workbook: ${response.status} ${response.statusText}`);
    }

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "gth-it-admin-"));
    const tmpPath = path.join(tmpDir, "source.xlsx");
    try {
      const buffer = Buffer.from(await response.arrayBuffer());
      await fs.writeFile(tmpPath, buffer);
      return await readWorkbookRows(tmpPath, worksheetName);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }

  if (resolved.kind === "file-url") {
    return readWorkbookRows(fileURLToPath(new URL(resolved.value)), worksheetName);
  }

  return readWorkbookRows(resolved.value, worksheetName);
}

function responseJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,PUT,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function responseBinary(res, statusCode, buffer, headers = {}) {
  res.writeHead(statusCode, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,PUT,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(buffer);
}

function safeContentDispositionFilename(fileName) {
  return String(fileName ?? "attachment.bin")
    .replace(/[\r\n"]/g, "_")
    .replace(/\u0000/g, "")
    .trim() || "attachment.bin";
}

async function loadDataState() {
  const state = await loadState();
  pruneState(state);
  return state;
}

async function persistState(state) {
  pruneState(state);
  await saveState(state);
  return state;
}

async function handleGetState() {
  return loadDataState();
}

async function handleUpdateConfig(payload) {
  const state = await loadDataState();
  const previousEditable = snapshotConfigForAudit(state.config);
  const nextEditable = sanitizeConfigDraft(payload);
  const nextEditableForAudit = snapshotConfigForAudit(nextEditable);
  const diff = diffConfig(previousEditable, nextEditableForAudit);

  if (!diff.changedFields.length) {
    return state;
  }

  state.config = {
    ...state.config,
    ...nextEditable,
    updatedAt: now(),
    updatedBy: "IT admin",
  };

  if (diff.changedFields.length) {
    state.adminAudit = [createAuditEntry("IT_AppConfig", "update", diff), ...state.adminAudit];
  }

  await persistState(state);
  return state;
}

function findCardFieldDefinition(definitions, idOrKey) {
  return definitions.find((definition) => definition.id === idOrKey || definition.key === idOrKey) ?? null;
}

function findAttachmentFieldDefinition(definitions, sectionKey, fieldKey) {
  if (!fieldKey) return null;
  return definitions.find(
    (definition) => definition.sectionKey === sectionKey && definition.key === fieldKey && definition.enabled !== false,
  ) ?? null;
}

function findCardSection(sections, sectionKey) {
  return sections.find((section) => section.key === sectionKey) ?? null;
}

function getNextSectionSortOrder(existingSections) {
  const maxSortOrder = existingSections.reduce(
    (max, section) => Math.max(max, Number(section?.sortOrder) || 0),
    0,
  );
  return maxSortOrder + 10;
}

function normalizeSectionDraft(payload = {}, existingSection = null) {
  const key = normalizeString(payload?.key ?? existingSection?.key);
  const title = normalizeString(payload?.title ?? existingSection?.title);
  const description = normalizeString(payload?.description ?? existingSection?.description);
  const sortOrderValue = payload?.sortOrder ?? existingSection?.sortOrder ?? null;
  const sortOrder = Number.isInteger(Number(sortOrderValue)) ? Number(sortOrderValue) : null;

  return {
    key,
    title: title || key,
    description,
    sortOrder,
    enabled: payload?.enabled ?? existingSection?.enabled ?? true,
    icon: normalizeString(payload?.icon ?? existingSection?.icon) || "section",
  };
}

function diffSectionDefinitions(before, after) {
  const fields = [];
  const summary = [];
  const beforeMap = new Map((before ?? []).map((item) => [item.key, item]));
  const afterMap = new Map((after ?? []).map((item) => [item.key, item]));

  for (const [key, next] of afterMap.entries()) {
    const previous = beforeMap.get(key);
    if (!previous) {
      fields.push(next.key);
      summary.push(`create ${next.key}`);
      continue;
    }

    for (const field of ["title", "description", "sortOrder", "enabled", "icon"]) {
      if (JSON.stringify(previous[field]) !== JSON.stringify(next[field])) {
        fields.push(`${next.key}.${field}`);
        summary.push(`${next.key}.${field}`);
      }
    }
  }

  return {
    changedFields: fields,
    summary: summary.length ? summary.join(", ") : "Bez změn",
  };
}

function normalizeCardFieldDraft(payload, existingDefinition = null) {
  const base = {
    id: existingDefinition?.id ?? payload?.id ?? crypto.randomUUID(),
    key: existingDefinition?.key ?? payload?.key ?? "",
    sectionKey: payload?.sectionKey ?? existingDefinition?.sectionKey ?? "other",
    label: payload?.label ?? existingDefinition?.label ?? "",
    type: payload?.type ?? existingDefinition?.type ?? "text",
    required: payload?.required ?? existingDefinition?.required ?? false,
    placeholder: payload?.placeholder ?? existingDefinition?.placeholder ?? "",
    helpText: payload?.helpText ?? existingDefinition?.helpText ?? "",
    sortOrder: payload?.sortOrder ?? existingDefinition?.sortOrder ?? 0,
    enabled: payload?.enabled ?? existingDefinition?.enabled ?? true,
    defaultValue: payload?.defaultValue ?? existingDefinition?.defaultValue ?? "",
    selectOptions: payload?.selectOptions ?? existingDefinition?.selectOptions ?? [],
  };
  return base;
}

async function handleGetCardDefinitions() {
  const state = await loadDataState();
  return {
    sections: state.cardSections,
    fieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleGetCardCompletionOverview() {
  const state = await loadDataState();
  const projection = await readProjectionPayload();
  const records = await loadCardValues();
  const recordsByKey = new Map(
    Array.isArray(records)
      ? records.map((record) => [String(record?.sourceKey ?? ""), record])
      : [],
  );

  const items = Array.isArray(projection?.items) ? projection.items : [];
  return items.map((item) => {
    const sourceKey = String(item?.cisloProvozu ?? item?.sourceKey ?? "");
    const record = recordsByKey.get(sourceKey) ?? recordsByKey.get(String(item?.sourceKey ?? "")) ?? null;
    const completion = buildCardDetailResponse(sourceKey, state.cardFieldDefinitions, record, [], state.cardSections).completion;
    return {
      sourceKey,
      cisloProvozu: item?.cisloProvozu ?? sourceKey,
      title: item?.title ?? sourceKey,
      status: completion.missingRequiredFields.length ? "neúplné" : "hotovo",
      completionPercent: completion.completionPercent,
      totalRequired: completion.totalRequired,
      filledRequired: completion.filledRequired,
      missingRequiredCount: completion.missingRequiredFields.length,
    };
  });
}

async function handleCreateCardFieldDefinition(payload) {
  const state = await loadDataState();
  const nextDefinition = sanitizeCardFieldDefinition(payload, payload?.id ?? null, state.cardFieldDefinitions, state.cardSections);

  if (!nextDefinition.key) {
    throw new Error("Field key is required.");
  }

  if (findCardFieldDefinition(state.cardFieldDefinitions, nextDefinition.key)) {
    const error = new Error("Field key already exists.");
    error.statusCode = 409;
    throw error;
  }

  state.cardFieldDefinitions = [...state.cardFieldDefinitions, nextDefinition];
  state.adminAudit = [
    createAuditEntry("IT_CardFieldDefinition", "create", {
      changedFields: [nextDefinition.key],
      summary: `create ${nextDefinition.key}`,
    }),
    ...state.adminAudit,
  ];
  await persistState(state);
  return {
    cardSections: state.cardSections,
    cardFieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleCreateCardSectionDefinition(payload = {}, createdBy = "IT admin") {
  const state = await loadDataState();
  const nextSectionDraft = normalizeSectionDraft(
    {
      ...payload,
      sortOrder: payload?.sortOrder ?? getNextSectionSortOrder(state.cardSections),
    },
  );

  if (!nextSectionDraft.key) {
    const error = new Error("Section key is required.");
    error.statusCode = 400;
    throw error;
  }

  if (findCardSection(state.cardSections, nextSectionDraft.key)) {
    const error = new Error(`Section "${nextSectionDraft.key}" already exists.`);
    error.statusCode = 409;
    throw error;
  }

  const nextSection = {
    key: nextSectionDraft.key,
    title: nextSectionDraft.title,
    description: nextSectionDraft.description,
    sortOrder: Number.isInteger(nextSectionDraft.sortOrder) && nextSectionDraft.sortOrder >= 0 ? nextSectionDraft.sortOrder : getNextSectionSortOrder(state.cardSections),
    enabled: nextSectionDraft.enabled !== false,
    icon: nextSectionDraft.icon,
  };

  state.cardSections = [...state.cardSections, nextSection].sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key, "cs"));
  state.adminAudit = [
    createAuditEntry(
      "IT_CardSectionDefinition",
      "create",
      {
        changedFields: [nextSection.key],
        summary: `create ${nextSection.key}`,
      },
      createdBy,
    ),
    ...state.adminAudit,
  ];

  await persistState(state);
  return {
    cardSections: state.cardSections,
    cardFieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleUpdateCardSectionDefinition(sectionKey, payload = {}, updatedBy = "IT admin") {
  const state = await loadDataState();
  const existing = findCardSection(state.cardSections, sectionKey);
  if (!existing) {
    const error = new Error("Section definition not found.");
    error.statusCode = 404;
    throw error;
  }

  const nextSectionDraft = normalizeSectionDraft(payload, existing);
  if (nextSectionDraft.key && nextSectionDraft.key !== existing.key) {
    const duplicate = findCardSection(state.cardSections, nextSectionDraft.key);
    if (duplicate) {
      const error = new Error(`Section "${nextSectionDraft.key}" already exists.`);
      error.statusCode = 409;
      throw error;
    }
  }

  const sectionKeyChanged = nextSectionDraft.key && nextSectionDraft.key !== existing.key;
  const renamedKey = sectionKeyChanged ? nextSectionDraft.key : existing.key;
  const nextSections = state.cardSections.map((section) =>
    section.key === existing.key
      ? {
          ...existing,
          title: nextSectionDraft.title,
          description: nextSectionDraft.description,
          sortOrder:
            Number.isInteger(nextSectionDraft.sortOrder) && nextSectionDraft.sortOrder >= 0
              ? nextSectionDraft.sortOrder
              : existing.sortOrder,
          enabled: nextSectionDraft.enabled !== false,
          icon: nextSectionDraft.icon,
          ...(sectionKeyChanged ? { key: renamedKey } : {}),
        }
      : section,
  );
  const diff = diffSectionDefinitions(state.cardSections, nextSections);

  if (!diff.changedFields.length) {
    return {
      cardSections: state.cardSections,
      cardFieldDefinitions: state.cardFieldDefinitions,
    };
  }

  if (sectionKeyChanged) {
    state.cardFieldDefinitions = state.cardFieldDefinitions.map((field) =>
      field.sectionKey === existing.key ? { ...field, sectionKey: renamedKey } : field,
    );
    const attachments = await loadAttachments();
    const nextAttachments = attachments.map((attachment) =>
      attachment.sectionKey === existing.key ? { ...attachment, sectionKey: renamedKey } : attachment,
    );
    await saveAttachments(nextAttachments);
  }

  state.cardSections = nextSections.sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key, "cs"));
  const auditDiff = sectionKeyChanged
    ? {
        changedFields: [`${existing.key}->${renamedKey}`, ...diff.changedFields],
        summary: `rename ${existing.key} -> ${renamedKey}${diff.summary ? `; ${diff.summary}` : ""}`,
      }
    : diff;
  state.adminAudit = [createAuditEntry("IT_CardSectionDefinition", "update", auditDiff, updatedBy), ...state.adminAudit];
  await persistState(state);
  return {
    cardSections: state.cardSections,
    cardFieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleUpdateCardFieldDefinition(idOrKey, payload) {
  const state = await loadDataState();
  const existing = findCardFieldDefinition(state.cardFieldDefinitions, idOrKey);
  if (!existing) {
    const error = new Error("Field definition not found.");
    error.statusCode = 404;
    throw error;
  }

  const nextDefinition = sanitizeCardFieldDefinition(
    normalizeCardFieldDraft(payload, existing),
    existing.id,
    state.cardFieldDefinitions,
    state.cardSections,
  );
  const nextDefinitions = state.cardFieldDefinitions.map((definition) =>
    definition.id === existing.id ? nextDefinition : definition
  );
  const diff = diffCardDefinitions(state.cardFieldDefinitions, nextDefinitions);

  if (!diff.changedFields.length) {
    return {
      cardSections: state.cardSections,
      cardFieldDefinitions: state.cardFieldDefinitions,
    };
  }

  state.cardFieldDefinitions = nextDefinitions;
  state.adminAudit = [createAuditEntry("IT_CardFieldDefinition", "update", diff), ...state.adminAudit];
  await persistState(state);
  return {
    cardSections: state.cardSections,
    cardFieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleSetCardFieldEnabled(idOrKey, enabled) {
  const state = await loadDataState();
  const existing = findCardFieldDefinition(state.cardFieldDefinitions, idOrKey);
  if (!existing) {
    const error = new Error("Field definition not found.");
    error.statusCode = 404;
    throw error;
  }

  const nextDefinitions = state.cardFieldDefinitions.map((definition) =>
    definition.id === existing.id ? { ...definition, enabled: Boolean(enabled) } : definition
  );
  const diff = diffCardDefinitions(state.cardFieldDefinitions, nextDefinitions);
  state.cardFieldDefinitions = nextDefinitions;
  state.adminAudit = [createAuditEntry("IT_CardFieldDefinition", Boolean(enabled) ? "update" : "disable", diff), ...state.adminAudit];
  await persistState(state);
  return {
    cardSections: state.cardSections,
    cardFieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleDeleteCardFieldDefinition(idOrKey, deletedBy = "IT admin") {
  const state = await loadDataState();
  const existing = findCardFieldDefinition(state.cardFieldDefinitions, idOrKey);
  if (!existing) {
    const error = new Error("Field definition not found.");
    error.statusCode = 404;
    throw error;
  }

  const nextDefinitions = state.cardFieldDefinitions.filter((definition) => definition.id !== existing.id);
  const allCardValues = await loadCardValues();
  const nextCardValues = Array.isArray(allCardValues)
    ? allCardValues.map((record) => {
        if (!record || !record.values || typeof record.values !== "object") return record;
        if (!Object.prototype.hasOwnProperty.call(record.values, existing.key)) return record;
        const nextValues = { ...record.values };
        delete nextValues[existing.key];
        const changedFields = Array.isArray(record.lastChangedFields)
          ? record.lastChangedFields.filter((field) => field !== existing.key)
          : [];
        return {
          ...record,
          values: nextValues,
          lastChangedFields: changedFields,
          updatedAt: now(),
          updatedBy: record.updatedBy ?? deletedBy,
        };
      })
    : [];

  const allAttachments = await loadAttachments();
  const removedAttachments = allAttachments.filter(
    (attachment) => attachment.sectionKey === existing.sectionKey && attachment.fieldKey === existing.key,
  );
  for (const attachment of removedAttachments) {
    await deleteAttachment(attachment.sourceKey, attachment.id);
  }

  await saveCardValues(nextCardValues);
  state.cardFieldDefinitions = nextDefinitions;
  state.adminAudit = [
    createAuditEntry(
      "IT_CardFieldDefinition",
      "delete",
      {
        changedFields: [
          existing.key,
          ...removedAttachments.flatMap((attachment) => [attachment.fileName, attachment.fieldKey].filter(Boolean)),
        ],
        summary: `delete ${existing.key}; removed ${removedAttachments.length} attachments`,
      },
      deletedBy,
    ),
    ...state.adminAudit,
  ];
  await persistState(state);
  return {
    cardSections: state.cardSections,
    cardFieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleDeleteCardSection(sectionKey, deletedBy = "IT admin") {
  const state = await loadDataState();
  const existing = findCardSection(state.cardSections, sectionKey);
  if (!existing) {
    const error = new Error("Section definition not found.");
    error.statusCode = 404;
    throw error;
  }

  const nextSections = state.cardSections.filter((section) => section.key !== sectionKey);
  const removedFields = state.cardFieldDefinitions.filter((field) => field.sectionKey === sectionKey);
  const nextDefinitions = state.cardFieldDefinitions.filter((field) => field.sectionKey !== sectionKey);
  const allAttachments = await loadAttachments();
  const removedAttachments = allAttachments.filter((attachment) => attachment.sectionKey === sectionKey);

  for (const attachment of removedAttachments) {
    await deleteAttachment(attachment.sourceKey, attachment.id);
  }

  state.cardSections = nextSections;
  state.cardFieldDefinitions = nextDefinitions;
  state.adminAudit = [
    createAuditEntry(
      "IT_CardSectionDefinition",
      "delete",
      {
        changedFields: [
          sectionKey,
          ...removedFields.map((field) => field.key),
          ...removedAttachments.flatMap((attachment) => [attachment.fileName, attachment.fieldKey].filter(Boolean)),
        ],
        summary: `${existing.title} removed; ${removedFields.length} fields and ${removedAttachments.length} attachments deleted`,
      },
      deletedBy,
    ),
    ...state.adminAudit,
  ];
  await persistState(state);
  return {
    cardSections: state.cardSections,
    cardFieldDefinitions: state.cardFieldDefinitions,
  };
}

async function handleGetCardDetail(sourceKey) {
  const state = await loadDataState();
  const definitions = await loadCardDefinitions();
  const records = await readJson(path.join(storeDir, "IT_ProvozCardValues.json"), []);
  const record = Array.isArray(records) ? records.find((entry) => entry.sourceKey === sourceKey) ?? null : null;
  const attachments = await loadAttachmentsForSource(sourceKey);
  return buildCardDetailResponse(sourceKey, definitions, record, attachments, state.cardSections);
}

async function handleUpsertCardDetail(sourceKey, payload) {
  const state = await loadDataState();
  const definitions = state.cardFieldDefinitions;
  const previousRecords = await readJson(path.join(storeDir, "IT_ProvozCardValues.json"), []);
  const previous = Array.isArray(previousRecords) ? previousRecords.find((entry) => entry.sourceKey === sourceKey) ?? null : null;
  const nextRecord = await upsertCardValues(sourceKey, payload?.values ?? {}, payload?.updatedBy ?? "UI user", definitions);
  if (previous && nextRecord.updatedAt === previous.updatedAt) {
    const attachments = await loadAttachmentsForSource(sourceKey);
    return buildCardDetailResponse(sourceKey, definitions, nextRecord, attachments, state.cardSections);
  }
  const diff = {
    changedFields: nextRecord.lastChangedFields,
    summary: nextRecord.lastChangedFields.length ? nextRecord.lastChangedFields.join(", ") : "Bez změn",
  };
  state.adminAudit = [createAuditEntry("IT_ProvozCardValues", previous ? "upsert" : "create", diff, payload?.updatedBy ?? "UI user"), ...state.adminAudit];
  await persistState(state);
  const attachments = await loadAttachmentsForSource(sourceKey);
  return buildCardDetailResponse(sourceKey, definitions, nextRecord, attachments, state.cardSections);
}

function normalizeAttachmentUploadDraft(payload, definitions) {
  if (!payload || !Array.isArray(payload.attachments) || !payload.attachments.length) {
    const error = new Error("At least one attachment is required.");
    error.statusCode = 400;
    throw error;
  }

  return payload.attachments.map((entry) => {
    const sectionKey = String(entry?.sectionKey ?? "").trim();
    const fieldKey = String(entry?.fieldKey ?? "").trim();
    if (!findCardSection(payload?.sections ?? [], sectionKey)) {
      const error = new Error(`Unknown sectionKey "${sectionKey}".`);
      error.statusCode = 400;
      throw error;
    }
    if (fieldKey && !findAttachmentFieldDefinition(definitions, sectionKey, fieldKey)) {
      const error = new Error(`Unknown fieldKey "${fieldKey}" in section "${sectionKey}".`);
      error.statusCode = 400;
      throw error;
    }
    const fileName = String(entry?.fileName ?? "").trim();
    const mimeType = String(entry?.mimeType ?? "").trim() || "application/octet-stream";
    const contentBase64 = String(entry?.contentBase64 ?? "").trim();
    if (!fileName) {
      const error = new Error("Attachment fileName is required.");
      error.statusCode = 400;
      throw error;
    }
    if (!contentBase64) {
      const error = new Error(`Attachment "${fileName}" has no content.`);
      error.statusCode = 400;
      throw error;
    }
    return {
      sectionKey,
      fieldKey: fieldKey || null,
      fileName,
      mimeType,
      size: Number(entry?.size) || 0,
      contentBase64,
    };
  });
}

async function handleListAttachments(sourceKey) {
  return loadAttachmentsForSource(sourceKey);
}

async function handleUploadAttachments(sourceKey, payload) {
  const state = await loadDataState();
  const uploads = normalizeAttachmentUploadDraft({ ...payload, sections: state.cardSections }, state.cardFieldDefinitions);
  const created = await storeAttachments(sourceKey, uploads, payload?.uploadedBy ?? "UI user");
  const auditSummary = created
    .map((entry) => `${entry.fileName} @ ${entry.sectionKey}${entry.fieldKey ? `.${entry.fieldKey}` : ""}`)
    .join(", ");
  state.adminAudit = [
    createAuditEntry("IT_ProvozCardAttachment", "upload", {
      changedFields: created.flatMap((entry) => [entry.sectionKey, entry.fieldKey].filter(Boolean)),
      summary: auditSummary || "upload attachment",
    }, payload?.uploadedBy ?? "UI user"),
    ...state.adminAudit,
  ];
  await persistState(state);
  const attachments = await loadAttachmentsForSource(sourceKey);
  const records = await readJson(path.join(storeDir, "IT_ProvozCardValues.json"), []);
  const record = Array.isArray(records) ? records.find((entry) => entry.sourceKey === sourceKey) ?? null : null;
  return buildCardDetailResponse(sourceKey, state.cardFieldDefinitions, record, attachments, state.cardSections);
}

async function handleDeleteAttachment(sourceKey, attachmentId, deletedBy = "UI user") {
  const state = await loadDataState();
  const attachments = await loadAttachmentsForSource(sourceKey);
  const existing = attachments.find((entry) => entry.id === attachmentId) ?? null;
  if (!existing) {
    const error = new Error("Attachment not found.");
    error.statusCode = 404;
    throw error;
  }

  const removed = await deleteAttachment(sourceKey, attachmentId);
  state.adminAudit = [
    createAuditEntry("IT_ProvozCardAttachment", "delete", {
      changedFields: [existing.sectionKey, existing.fieldKey].filter(Boolean),
      summary: `${existing.fileName} deleted`,
    }, deletedBy),
    ...state.adminAudit,
  ];
  await persistState(state);
  const records = await readJson(path.join(storeDir, "IT_ProvozCardValues.json"), []);
  const record = Array.isArray(records) ? records.find((entry) => entry.sourceKey === sourceKey) ?? null : null;
  return {
    removed,
    detail: buildCardDetailResponse(sourceKey, state.cardFieldDefinitions, record, await loadAttachmentsForSource(sourceKey), state.cardSections),
  };
}

async function handleListGallery(sourceKey) {
  return loadGalleryForSource(sourceKey);
}

async function handleUploadGallery(sourceKey, payload) {
  const state = await loadDataState();
  const uploads = Array.isArray(payload?.photos) ? payload.photos : [];
  if (!uploads.length) {
    const error = new Error("At least one gallery photo is required.");
    error.statusCode = 400;
    throw error;
  }

  const created = await storeGalleryPhotos(sourceKey, uploads, payload?.uploadedBy ?? "UI user");
  state.adminAudit = [
    createAuditEntry(
      "IT_ProvozGalleryPhoto",
      "upload",
      {
        changedFields: created.flatMap((entry) => ["gallery", entry.id]),
        summary: created.map((entry) => entry.fileName).join(", ") || "upload gallery photos",
      },
      payload?.uploadedBy ?? "UI user",
    ),
    ...state.adminAudit,
  ];
  await persistState(state);
  return loadGalleryForSource(sourceKey);
}

async function handleUpdateGalleryPhoto(sourceKey, photoId, payload) {
  const state = await loadDataState();
  const updated = await updateGalleryPhoto(sourceKey, photoId, payload ?? {});
  if (!updated) {
    const error = new Error("Gallery photo not found.");
    error.statusCode = 404;
    throw error;
  }
  state.adminAudit = [
    createAuditEntry(
      "IT_ProvozGalleryPhoto",
      "update",
      {
        changedFields: ["title", "description"],
        summary: `${updated.fileName}: metadata updated`,
      },
      payload?.updatedBy ?? "UI user",
    ),
    ...state.adminAudit,
  ];
  await persistState(state);
  return loadGalleryForSource(sourceKey);
}

async function handleDeleteGalleryPhoto(sourceKey, photoId, deletedBy = "UI user") {
  const state = await loadDataState();
  const removed = await deleteGalleryPhoto(sourceKey, photoId);
  if (!removed) {
    const error = new Error("Gallery photo not found.");
    error.statusCode = 404;
    throw error;
  }
  state.adminAudit = [
    createAuditEntry(
      "IT_ProvozGalleryPhoto",
      "delete",
      {
        changedFields: ["gallery"],
        summary: `${removed.fileName} deleted`,
      },
      deletedBy,
    ),
    ...state.adminAudit,
  ];
  await persistState(state);
  return loadGalleryForSource(sourceKey);
}

async function handleDownloadGalleryPhoto(sourceKey, photoId) {
  const photo = await readGalleryBuffer(sourceKey, photoId);
  if (!photo) {
    const error = new Error("Gallery photo not found.");
    error.statusCode = 404;
    throw error;
  }
  return photo;
}

async function handleDownloadAttachment(sourceKey, attachmentId) {
  const attachment = await readAttachmentBuffer(sourceKey, attachmentId);
  if (!attachment) {
    const error = new Error("Attachment not found.");
    error.statusCode = 404;
    throw error;
  }
  return attachment;
}

async function handleRunSync() {
  const state = await loadDataState();
  if (!state.config.runtimeFlags.allowManualSync) {
    const error = new Error("Manual sync is disabled by runtime flags.");
    error.statusCode = 403;
    throw error;
  }

  const run = createRunRecord(state.config);
  state.syncRuns = [run, ...state.syncRuns];
  state.syncRunLogs = [createRunLog(run.id, "info", "SYNC_START", "Ruční sync spuštěn.", `Provider=${state.config.provider}; worksheet=${state.config.worksheetName}; dryRun=${state.config.runtimeFlags.dryRun}`), ...state.syncRunLogs];

  try {
    if (state.config.runtimeFlags.enableDetailedLogs) {
      state.syncRunLogs = [
        createRunLog(run.id, "info", "SYNC_READ", "Načítám zdrojový Excel.", redactWorkbookReference(state.config.sourceWorkbook)),
        ...state.syncRunLogs,
      ];
    }

    const sourceRows = await readSourceRows(state.config.sourceWorkbook, state.config.worksheetName);
    const projection = await readProjectionPayload();
    const result = syncProjection(sourceRows, projection.items ?? [], {
      sourceWorkbook: redactWorkbookReference(state.config.sourceWorkbook),
      worksheet: state.config.worksheetName,
      mode: state.config.syncMode,
      syncedAt: now(),
    });

    if (!state.config.runtimeFlags.dryRun) {
      await fs.writeFile(projectionPath, `${JSON.stringify(result.payload, null, 2)}\n`, "utf8");
    }

    const summary = result.summary;
    const durationMs = Math.max(0, Date.now() - new Date(run.startedAt).getTime());
    run.finishedAt = now();
    run.durationMs = durationMs;
    run.status = "success";
    run.summary = summary;
    run.message = state.config.runtimeFlags.dryRun
      ? `Dry run dokončen: ${buildRunSummary(summary)}`
      : `Sync dokončen: ${buildRunSummary(summary)}`;

    state.syncRunLogs = [
      createRunLog(run.id, "info", "SYNC_DONE", "Sync dokončen.", run.message),
      ...state.syncRunLogs,
    ];
  } catch (error) {
    const durationMs = Math.max(0, Date.now() - new Date(run.startedAt).getTime());
    run.finishedAt = now();
    run.durationMs = durationMs;
    run.status = "failed";
    run.summary = null;
    run.message = toSafeErrorMessage(error);
    state.syncRunLogs = [
      createRunLog(run.id, "error", "SYNC_FAIL", "Sync selhal.", run.message),
      ...state.syncRunLogs,
    ];
  }

  state.syncRuns = [run, ...state.syncRuns.filter((entry) => entry.id !== run.id)];
  await persistState(state);
  return state;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,PUT,POST,PATCH,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", "http://localhost");
    const route = url.pathname.replace(/^\/api\/admin/, "") || "/";

    if (req.method === "GET" && route === "/health") {
      responseJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && route === "/state") {
      responseJson(res, 200, await handleGetState());
      return;
    }

    if (req.method === "PUT" && route === "/config") {
      const body = await readRequestBody(req);
      responseJson(res, 200, await handleUpdateConfig(body));
      return;
    }

    if (req.method === "POST" && route === "/sync") {
      responseJson(res, 200, await handleRunSync());
      return;
    }

    if (req.method === "GET" && route === "/card-definitions") {
      responseJson(res, 200, await handleGetCardDefinitions());
      return;
    }

    if (req.method === "GET" && route === "/card-completion") {
      responseJson(res, 200, await handleGetCardCompletionOverview());
      return;
    }

    if (req.method === "POST" && route === "/card-definitions/fields") {
      const body = await readRequestBody(req);
      responseJson(res, 200, await handleCreateCardFieldDefinition(body));
      return;
    }

    if (req.method === "POST" && route === "/card-definitions/sections") {
      const body = await readRequestBody(req);
      responseJson(res, 200, await handleCreateCardSectionDefinition(body));
      return;
    }

    if (req.method === "PUT" && route.startsWith("/card-definitions/sections/")) {
      const sectionKey = decodeURIComponent(route.replace("/card-definitions/sections/", ""));
      const body = await readRequestBody(req);
      responseJson(res, 200, await handleUpdateCardSectionDefinition(sectionKey, body));
      return;
    }

    if (req.method === "PUT" && route.startsWith("/card-definitions/fields/")) {
      const fieldId = decodeURIComponent(route.replace("/card-definitions/fields/", ""));
      const body = await readRequestBody(req);
      responseJson(res, 200, await handleUpdateCardFieldDefinition(fieldId, body));
      return;
    }

    if (req.method === "PATCH" && route.startsWith("/card-definitions/fields/") && route.endsWith("/enabled")) {
      const fieldId = decodeURIComponent(route.replace("/card-definitions/fields/", "").replace("/enabled", ""));
      const body = await readRequestBody(req);
      responseJson(res, 200, await handleSetCardFieldEnabled(fieldId, body?.enabled));
      return;
    }

    if (req.method === "DELETE" && route.startsWith("/card-definitions/fields/")) {
      const fieldId = decodeURIComponent(route.replace("/card-definitions/fields/", ""));
      responseJson(res, 200, await handleDeleteCardFieldDefinition(fieldId));
      return;
    }

    if (req.method === "DELETE" && route.startsWith("/card-definitions/sections/")) {
      const sectionKey = decodeURIComponent(route.replace("/card-definitions/sections/", ""));
      responseJson(res, 200, await handleDeleteCardSection(sectionKey));
      return;
    }

    if (route.startsWith("/api/provozy-cards/")) {
      const tail = route.replace("/api/provozy-cards/", "");
      const [sourceKeyPart, ...restParts] = tail.split("/");
      const sourceKey = decodeURIComponent(sourceKeyPart);
      const rest = restParts.join("/");

      if (req.method === "GET" && !rest) {
        responseJson(res, 200, await handleGetCardDetail(sourceKey));
        return;
      }

      if (req.method === "PUT" && !rest) {
        const body = await readRequestBody(req);
        responseJson(res, 200, await handleUpsertCardDetail(sourceKey, body));
        return;
      }

      if (req.method === "GET" && rest === "attachments") {
        responseJson(res, 200, await handleListAttachments(sourceKey));
        return;
      }

      if (req.method === "GET" && rest === "gallery") {
        responseJson(res, 200, await handleListGallery(sourceKey));
        return;
      }

      if (req.method === "POST" && rest === "attachments") {
        const body = await readRequestBody(req);
        responseJson(res, 200, await handleUploadAttachments(sourceKey, body));
        return;
      }

      if (req.method === "POST" && rest === "gallery") {
        const body = await readRequestBody(req);
        responseJson(res, 200, await handleUploadGallery(sourceKey, body));
        return;
      }

      if (req.method === "PATCH" && rest.startsWith("gallery/")) {
        const photoId = decodeURIComponent(rest.replace("gallery/", ""));
        const body = await readRequestBody(req);
        responseJson(res, 200, await handleUpdateGalleryPhoto(sourceKey, photoId, body));
        return;
      }

      if (req.method === "DELETE" && rest.startsWith("gallery/") && !rest.endsWith("/download")) {
        const photoId = decodeURIComponent(rest.replace("gallery/", ""));
        responseJson(res, 200, await handleDeleteGalleryPhoto(sourceKey, photoId, "UI user"));
        return;
      }

      if (req.method === "GET" && rest.startsWith("gallery/") && rest.endsWith("/download")) {
        const photoId = decodeURIComponent(rest.replace("gallery/", "").replace("/download", ""));
        const photo = await handleDownloadGalleryPhoto(sourceKey, photoId);
        const { record, buffer } = photo;
        responseBinary(res, 200, buffer, {
          "Content-Type": record.mimeType || "application/octet-stream",
          "Content-Disposition": `inline; filename="${safeContentDispositionFilename(record.fileName)}"`,
        });
        return;
      }

      if (req.method === "DELETE" && rest.startsWith("attachments/") && !rest.endsWith("/download")) {
        const attachmentId = decodeURIComponent(rest.replace("attachments/", ""));
        const result = await handleDeleteAttachment(sourceKey, attachmentId, "UI user");
        responseJson(res, 200, result.detail);
        return;
      }

      if (req.method === "GET" && rest.startsWith("attachments/") && rest.endsWith("/download")) {
        const attachmentId = decodeURIComponent(rest.replace("attachments/", "").replace("/download", ""));
        const attachment = await handleDownloadAttachment(sourceKey, attachmentId);
        const { record, buffer } = attachment;
        responseBinary(res, 200, buffer, {
          "Content-Type": record.mimeType || "application/octet-stream",
          "Content-Disposition": `attachment; filename="${safeContentDispositionFilename(record.fileName)}"`,
        });
        return;
      }
    }

    responseJson(res, 404, { ok: false, error: "Not found" });
  } catch (error) {
    responseJson(res, toErrorStatus(error), { ok: false, error: toSafeErrorMessage(error) });
  }
});

async function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : null);
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

await persistState(await loadState());

server.listen(serverPort, "127.0.0.1", () => {
  console.log(`[it-admin-api] listening on http://127.0.0.1:${serverPort}`);
});
