import type {
  ProvozyProjectionItem,
  ProvozyProjectionMeta,
  ProvozyProjectionPayload,
  ProvozySyncMode,
  ProvozySyncSummary,
} from "../../core/provozyProjection";
import { toProjectionCompareSignature } from "./provozyMapper";

export interface SyncProvozyProjectionInput {
  sourceWorkbook: string;
  worksheet: string;
  mode: ProvozySyncMode;
  syncedAt: string;
  sourceItems: ProvozyProjectionItem[];
  existingItems?: ProvozyProjectionItem[];
}

export interface SyncProvozyProjectionResult {
  payload: ProvozyProjectionPayload;
  summary: ProvozySyncSummary;
}

function cloneItem(item: ProvozyProjectionItem) {
  return { ...item };
}

function archiveMissingItem(item: ProvozyProjectionItem) {
  return {
    ...item,
    stavProvozu: "Archivni" as const,
    isActive: false,
    searchText: [item.searchText, "archivni"].filter(Boolean).join(" "),
  };
}

export function syncProvozyProjection(input: SyncProvozyProjectionInput): SyncProvozyProjectionResult {
  const existingByKey = new Map((input.existingItems ?? []).map((item) => [item.sourceKey, item]));
  const seen = new Set<string>();
  const items: ProvozyProjectionItem[] = [];

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let archived = 0;
  let errors = 0;

  for (const sourceItem of input.sourceItems) {
    if (seen.has(sourceItem.sourceKey)) {
      errors += 1;
      continue;
    }

    seen.add(sourceItem.sourceKey);
    const previous = existingByKey.get(sourceItem.sourceKey);
    const current = cloneItem(sourceItem);

    if (!previous) {
      created += 1;
      items.push(current);
      continue;
    }

    const previousSignature = toProjectionCompareSignature(previous);
    const currentSignature = toProjectionCompareSignature(current);
    if (previousSignature === currentSignature) {
      skipped += 1;
      items.push(previous);
      continue;
    }

    updated += 1;
    items.push(current);
  }

  for (const previous of input.existingItems ?? []) {
    if (seen.has(previous.sourceKey)) continue;
    archived += 1;
    items.push(archiveMissingItem(previous));
  }

  items.sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));

  const active = items.filter((item) => item.isActive).length;
  const summary: ProvozySyncSummary = {
    total: items.length,
    active,
    created,
    updated,
    archived,
    skipped,
    errors,
  };

  const meta: ProvozyProjectionMeta = {
    sourceWorkbook: input.sourceWorkbook,
    worksheet: input.worksheet,
    mode: input.mode,
    syncedAt: input.syncedAt,
    total: summary.total,
    active: summary.active,
    created: summary.created,
    updated: summary.updated,
    archived: summary.archived,
    skipped: summary.skipped,
    errors: summary.errors,
  };

  return {
    payload: {
      meta,
      items,
    },
    summary,
  };
}
