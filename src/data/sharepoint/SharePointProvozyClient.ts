import type { ProvozyProjectionPayload } from "../../core/provozyProjection";
import type { SharePointAdapterConfig, SharePointProvozyEnvelope } from "./sharepointTypes";

function buildUrl(baseUrl: string, path: string) {
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return new URL(path.replace(/^\/+/, ""), normalizedBase);
}

function buildHeaders(config: SharePointAdapterConfig) {
  return {
    "Content-Type": "application/json",
    "X-Provozy-Site-Id": config.siteId,
    "X-Provozy-List-Id": config.listId,
  };
}

export class SharePointProvozyClient {
  constructor(private readonly config: SharePointAdapterConfig) {}

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(buildUrl(this.config.apiBaseUrl, path), {
        ...init,
        headers: {
          ...buildHeaders(this.config),
          ...(init?.headers ?? {}),
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`SharePoint adapter error: ${response.status} ${response.statusText}`);
      }

      if (response.status === 204) {
        return undefined as T;
      }

      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async readProjection(): Promise<ProvozyProjectionPayload> {
    return this.requestJson<SharePointProvozyEnvelope>("provozy", { method: "GET" });
  }

  async writeProjection(payload: ProvozyProjectionPayload): Promise<void> {
    await this.requestJson<void>("provozy", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }
}
