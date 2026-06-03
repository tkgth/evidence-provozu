import type {
  ProvozyProjectionItem,
  ProvozyProjectionMeta,
  ProvozyProjectionPayload,
  ProvozySyncMode,
  ProvozySyncSummary,
} from "../../core/provozyProjection";

export type ProvozyProvider = "mock" | "sharepoint";

export interface SharePointAdapterConfig {
  apiBaseUrl: string;
  siteId: string;
  listId: string;
  timeoutMs: number;
  batchSize: number;
}

export interface ProvozyProviderConfig {
  provider: ProvozyProvider;
  sharepoint: SharePointAdapterConfig | null;
}

export interface SharePointProvozyEnvelope {
  meta: ProvozyProjectionMeta;
  items: ProvozyProjectionItem[];
}

export interface SharePointProvozySyncRequest {
  sourceWorkbook: string;
  worksheet: string;
  mode: ProvozySyncMode;
  syncedAt: string;
}

export interface SharePointProvozySyncResult {
  payload: ProvozyProjectionPayload;
  summary: ProvozySyncSummary;
}
