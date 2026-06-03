export interface ProvozGalleryPhotoMetadata {
  id: string;
  sourceKey: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  title: string;
  description: string;
}

export interface ProvozGalleryPhotoUploadPayload {
  fileName: string;
  mimeType: string;
  size: number;
  contentBase64: string;
  title?: string;
  description?: string;
}

export interface ProvozGalleryDetailResponse {
  sourceKey: string;
  photos: ProvozGalleryPhotoMetadata[];
}
