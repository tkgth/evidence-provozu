import type { ProvozCardDetailResponse, ProvozCardFieldValue } from "../core/provozCardMeta";

const baseUrl = "http://127.0.0.1:8790/api/provozy-cards";
const adminBaseUrl = "http://127.0.0.1:8790/api/admin";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Card API error: ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}

export async function loadProvozCard(sourceKey: string): Promise<ProvozCardDetailResponse> {
  return requestJson<ProvozCardDetailResponse>(`/${encodeURIComponent(sourceKey)}`, { method: "GET" });
}

export async function saveProvozCard(
  sourceKey: string,
  values: Record<string, ProvozCardFieldValue>,
  updatedBy = "UI user",
): Promise<ProvozCardDetailResponse> {
  return requestJson<ProvozCardDetailResponse>(`/${encodeURIComponent(sourceKey)}`, {
    method: "PUT",
    body: JSON.stringify({ values, updatedBy }),
  });
}

export interface ProvozCardCompletionOverview {
  sourceKey: string;
  cisloProvozu: string;
  title: string;
  status: "hotovo" | "neúplné";
  completionPercent: number;
  totalRequired: number;
  filledRequired: number;
  missingRequiredCount: number;
}

export async function loadProvozCardCompletionOverview(): Promise<ProvozCardCompletionOverview[]> {
  return requestAdminJson<ProvozCardCompletionOverview[]>(`/card-completion`, { method: "GET" });
}

async function requestAdminJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${adminBaseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Admin API error: ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}
