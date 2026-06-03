import type { ProvozCardAttachmentMetadata, ProvozCardDetailResponse } from "../core/provozCardMeta";

const baseUrl = "http://127.0.0.1:8790/api/provozy-cards";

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
    throw new Error(text || `Attachment API error: ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}

export interface ProvozCardAttachmentUploadPayload {
  sectionKey: string;
  fieldKey?: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  contentBase64: string;
}

export async function uploadProvozCardAttachments(
  sourceKey: string,
  attachments: ProvozCardAttachmentUploadPayload[],
  uploadedBy = "UI user",
): Promise<ProvozCardDetailResponse> {
  return requestJson<ProvozCardDetailResponse>(`/${encodeURIComponent(sourceKey)}/attachments`, {
    method: "POST",
    body: JSON.stringify({ attachments, uploadedBy }),
  });
}

export async function deleteProvozCardAttachment(
  sourceKey: string,
  attachmentId: string,
): Promise<ProvozCardDetailResponse> {
  return requestJson<ProvozCardDetailResponse>(
    `/${encodeURIComponent(sourceKey)}/attachments/${encodeURIComponent(attachmentId)}`,
    { method: "DELETE" },
  );
}

export function getProvozCardAttachmentDownloadUrl(sourceKey: string, attachmentId: string) {
  return `${baseUrl}/${encodeURIComponent(sourceKey)}/attachments/${encodeURIComponent(attachmentId)}/download`;
}

export type { ProvozCardAttachmentMetadata };
