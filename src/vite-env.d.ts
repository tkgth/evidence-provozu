/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly PROVOZY_PROVIDER?: string;
  readonly PROVOZY_API_BASE_URL?: string;
  readonly PROVOZY_SITE_ID?: string;
  readonly PROVOZY_LIST_ID?: string;
  readonly PROVOZY_TIMEOUT_MS?: string;
  readonly PROVOZY_BATCH_SIZE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
