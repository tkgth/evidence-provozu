import type {
  ProvozCardDetailResponse,
  ProvozCardFieldDefinition,
  ProvozCardSectionDefinition,
} from "../core/provozCardMeta";

export type ITProvider = "mock" | "sharepoint";
export type ITSyncMode = "daily" | "manual";
export type ITSyncRunStatus = "running" | "success" | "failed";
export type ITSyncLogLevel = "info" | "warn" | "error";

export interface ITAppConfigRuntimeFlags {
  allowManualSync: boolean;
  enableDetailedLogs: boolean;
  dryRun: boolean;
}

export interface ITAppConfigHousekeeping {
  syncRunRetentionDays: number;
  syncLogRetentionDays: number;
  maxLogsPerRun: number;
}

export interface ITAppConfig {
  id: string;
  sourceWorkbook: string;
  provider: ITProvider;
  syncMode: ITSyncMode;
  worksheetName: string;
  runtimeFlags: ITAppConfigRuntimeFlags;
  housekeeping: ITAppConfigHousekeeping;
  updatedAt: string;
  updatedBy: string;
}

export interface ITSyncSummary {
  total: number;
  active: number;
  created: number;
  updated: number;
  archived: number;
  skipped: number;
  errors: number;
}

export interface ITSyncRun {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  triggeredBy: "manual" | "system";
  status: ITSyncRunStatus;
  provider: ITProvider;
  syncMode: ITSyncMode;
  sourceWorkbook: string;
  worksheetName: string;
  summary: ITSyncSummary | null;
  message: string;
}

export interface ITSyncRunLog {
  id: string;
  runId: string;
  timestamp: string;
  level: ITSyncLogLevel;
  code: string;
  message: string;
  details: string | null;
}

export interface ITAdminAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  entity: "IT_AppConfig" | "IT_CardSectionDefinition" | "IT_CardFieldDefinition" | "IT_ProvozCardValues" | "IT_ProvozCardAttachment";
  action: "update" | "create" | "disable" | "upsert" | "upload" | "delete";
  changedFields: string[];
  summary: string;
}

export interface ITAdminState {
  config: ITAppConfig;
  syncRuns: ITSyncRun[];
  syncRunLogs: ITSyncRunLog[];
  adminAudit: ITAdminAuditEntry[];
  cardSections: ProvozCardSectionDefinition[];
  cardFieldDefinitions: ProvozCardFieldDefinition[];
}

export interface ITAppConfigDraft {
  sourceWorkbook: string;
  provider: ITProvider;
  syncMode: ITSyncMode;
  worksheetName: string;
  runtimeFlags: ITAppConfigRuntimeFlags;
  housekeeping: ITAppConfigHousekeeping;
}

export interface ITCardFieldDraft {
  id: string;
  key: string;
  sectionKey: string;
  label: string;
  type: ProvozCardFieldDefinition["type"];
  required: boolean;
  placeholder: string;
  helpText: string;
  sortOrder: number;
  enabled: boolean;
  defaultValue: string;
  selectOptions: string;
}

export interface ITCardSectionDraft {
  key: string;
  title: string;
  description: string;
  sortOrder: number;
  enabled: boolean;
  icon: string;
}

export interface ITCardFieldUpsertPayload {
  id?: string;
  key: string;
  sectionKey: string;
  label: string;
  type: ProvozCardFieldDefinition["type"];
  required: boolean;
  placeholder: string;
  helpText: string;
  sortOrder: number;
  enabled: boolean;
  defaultValue: string | boolean | null;
  selectOptions: Array<{ value: string; label: string }>;
}

export interface ITCardSectionUpsertPayload {
  key?: string;
  title: string;
  description: string;
  sortOrder: number;
  enabled: boolean;
  icon: string;
}

export interface ITCardValueRecord extends ProvozCardDetailResponse {}
