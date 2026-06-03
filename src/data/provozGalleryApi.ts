import type {
  ProvozGalleryDetailResponse,
  ProvozGalleryPhotoMetadata,
  ProvozGalleryPhotoUploadPayload,
} from "../core/provozGalleryMeta";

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
    throw new Error(text || `Gallery API error: ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}

export async function loadProvozGallery(sourceKey: string): Promise<ProvozGalleryPhotoMetadata[]> {
  return requestJson<ProvozGalleryPhotoMetadata[]>(`/${encodeURIComponent(sourceKey)}/gallery`, { method: "GET" });
}

export async function uploadProvozGalleryPhotos(
  sourceKey: string,
  photos: ProvozGalleryPhotoUploadPayload[],
  uploadedBy = "UI user",
): Promise<ProvozGalleryPhotoMetadata[]> {
  return requestJson<ProvozGalleryPhotoMetadata[]>(`/${encodeURIComponent(sourceKey)}/gallery`, {
    method: "POST",
    body: JSON.stringify({ photos, uploadedBy }),
  });
}

export async function updateProvozGalleryPhoto(
  sourceKey: string,
  photoId: string,
  patch: Pick<ProvozGalleryPhotoUploadPayload, "title" | "description"> & { updatedBy?: string },
): Promise<ProvozGalleryPhotoMetadata[]> {
  return requestJson<ProvozGalleryPhotoMetadata[]>(`/${encodeURIComponent(sourceKey)}/gallery/${encodeURIComponent(photoId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export async function deleteProvozGalleryPhoto(
  sourceKey: string,
  photoId: string,
): Promise<ProvozGalleryPhotoMetadata[]> {
  return requestJson<ProvozGalleryPhotoMetadata[]>(`/${encodeURIComponent(sourceKey)}/gallery/${encodeURIComponent(photoId)}`, {
    method: "DELETE",
  });
}

export function getProvozGalleryPhotoDownloadUrl(sourceKey: string, photoId: string) {
  return `${baseUrl}/${encodeURIComponent(sourceKey)}/gallery/${encodeURIComponent(photoId)}/download`;
}

export type { ProvozGalleryPhotoMetadata, ProvozGalleryPhotoUploadPayload, ProvozGalleryDetailResponse };
