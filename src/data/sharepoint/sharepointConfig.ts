import type { ProvozyProviderConfig, ProvozyProvider } from "./sharepointTypes";

type ProvozyEnv = ImportMetaEnv & {
  readonly PROVOZY_PROVIDER?: string;
  readonly PROVOZY_API_BASE_URL?: string;
  readonly PROVOZY_SITE_ID?: string;
  readonly PROVOZY_LIST_ID?: string;
  readonly PROVOZY_TIMEOUT_MS?: string;
  readonly PROVOZY_BATCH_SIZE?: string;
};

const env = import.meta.env as ProvozyEnv;

function readProvider(value: string | undefined): ProvozyProvider {
  return value === "sharepoint" ? "sharepoint" : "mock";
}

function readNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getProvozyProviderConfig(): ProvozyProviderConfig {
  const provider = readProvider(env.PROVOZY_PROVIDER);
  const apiBaseUrl = env.PROVOZY_API_BASE_URL?.trim() ?? "";
  const siteId = env.PROVOZY_SITE_ID?.trim() ?? "";
  const listId = env.PROVOZY_LIST_ID?.trim() ?? "";

  if (provider !== "sharepoint") {
    return { provider, sharepoint: null };
  }

  if (!apiBaseUrl || !siteId || !listId) {
    return { provider, sharepoint: null };
  }

  return {
    provider,
    sharepoint: {
      apiBaseUrl,
      siteId,
      listId,
      timeoutMs: readNumber(env.PROVOZY_TIMEOUT_MS, 15000),
      batchSize: readNumber(env.PROVOZY_BATCH_SIZE, 100),
    },
  };
}

export function getProviderName() {
  return getProvozyProviderConfig().provider;
}

export function getSharePointConfigOrNull() {
  return getProvozyProviderConfig().sharepoint;
}
