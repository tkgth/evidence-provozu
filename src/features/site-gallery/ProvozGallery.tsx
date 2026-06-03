import { useEffect, useMemo, useRef, useState } from "react";
import type { Provoz } from "../../core/types";
import type { ProvozGalleryPhotoMetadata, ProvozGalleryPhotoUploadPayload } from "../../core/provozGalleryMeta";
import {
  deleteProvozGalleryPhoto,
  getProvozGalleryPhotoDownloadUrl,
  loadProvozGallery,
  updateProvozGalleryPhoto,
  uploadProvozGalleryPhotos,
} from "../../data/provozGalleryApi";

interface ProvozGalleryProps {
  site: Provoz;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Soubor "${file.name}" se nepodařilo načíst.`));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const base64 = result.includes(",") ? result.split(",")[1] ?? "" : result;
      resolve(base64);
    };
    reader.readAsDataURL(file);
  });
}

function buildTitleFallback(fileName: string) {
  return fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

function formatDateTime(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Neznámé datum";
  return new Intl.DateTimeFormat("cs-CZ", { dateStyle: "medium", timeStyle: "short" }).format(parsed);
}

function formatFileSize(size: number) {
  if (!Number.isFinite(size) || size <= 0) return "0 B";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} kB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function ProvozGallery({ site }: ProvozGalleryProps) {
  const [photos, setPhotos] = useState<ProvozGalleryPhotoMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busyPhotoId, setBusyPhotoId] = useState<string | null>(null);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{ title: string; description: string }>({ title: "", description: "" });
  const [deletePrompt, setDeletePrompt] = useState<ProvozGalleryPhotoMetadata | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError(null);
        const nextPhotos = await loadProvozGallery(site.cisloProvozu);
        if (cancelled) return;
        setPhotos(nextPhotos);
        setActivePhotoId((current) => (nextPhotos.some((photo) => photo.id === current) ? current : null));
      } catch (loadError) {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : "Galerii provozu se nepodařilo načíst.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [site.cisloProvozu]);

  useEffect(() => {
    if (!activePhotoId) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActivePhotoId(null);
        setDeletePrompt(null);
        setMetaError(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activePhotoId]);

  useEffect(() => {
    if (!activePhotoId) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [activePhotoId]);

  const activePhoto = useMemo(() => photos.find((photo) => photo.id === activePhotoId) ?? null, [activePhotoId, photos]);

  useEffect(() => {
    if (!activePhoto) return;
    setEditDraft({
      title: activePhoto.title,
      description: activePhoto.description,
    });
    setMetaError(null);
  }, [activePhoto]);

  async function handleUpload(files: FileList | null) {
    if (!files || !files.length) return;

    try {
      setUploading(true);
      setError(null);
      const uploads: ProvozGalleryPhotoUploadPayload[] = await Promise.all(
        Array.from(files).map(async (file) => ({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          contentBase64: await readFileAsBase64(file),
          title: buildTitleFallback(file.name),
          description: "",
        })),
      );
      const nextPhotos = await uploadProvozGalleryPhotos(site.cisloProvozu, uploads);
      setPhotos(nextPhotos);
      setActivePhotoId(null);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Fotky se nepodařilo nahrát.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleSaveMetadata() {
    if (!activePhoto) return;

    try {
      setBusyPhotoId(activePhoto.id);
      setMetaError(null);
      const nextPhotos = await updateProvozGalleryPhoto(site.cisloProvozu, activePhoto.id, {
        title: editDraft.title,
        description: editDraft.description,
      });
      setPhotos(nextPhotos);
      setActivePhotoId(activePhoto.id);
    } catch (saveError) {
      setMetaError(saveError instanceof Error ? saveError.message : "Metadata fotky se nepodařilo uložit.");
    } finally {
      setBusyPhotoId(null);
    }
  }

  async function confirmDeletePhoto() {
    if (!deletePrompt) return;
    try {
      setBusyPhotoId(deletePrompt.id);
      setMetaError(null);
      const nextPhotos = await deleteProvozGalleryPhoto(site.cisloProvozu, deletePrompt.id);
      setPhotos(nextPhotos);
      setDeletePrompt(null);
      setActivePhotoId(null);
    } catch (deleteError) {
      setMetaError(deleteError instanceof Error ? deleteError.message : "Fotku se nepodařilo smazat.");
    } finally {
      setBusyPhotoId(null);
    }
  }

  if (loading) {
    return <div className="gallery-empty">Načítám fotogalerii provozu...</div>;
  }

  return (
    <section className="gallery-block" aria-label="Fotogalerie provozu">
      <div className="gallery-block__head">
        <div className="gallery-block__copy">
          <h3>Fotogalerie</h3>
          <p>Jedna galerie pro celý provoz s rychlým přístupem k náhledu, metadatům a mazání.</p>
        </div>

        <div className="gallery-block__summary" aria-label="Souhrn fotogalerie">
          <article className="gallery-stat">
            <span>Fotografií</span>
            <strong>{photos.length}</strong>
          </article>
          <article className="gallery-stat">
            <span>Vybraná</span>
            <strong>{activePhoto ? activePhoto.title || activePhoto.fileName : "Žádná"}</strong>
          </article>
          <article className="gallery-stat gallery-stat--wide">
            <span>Poslední nahrání</span>
            <strong>{photos[0] ? formatDateTime(photos[0].uploadedAt) : "Bez fotek"}</strong>
          </article>
        </div>

        <div className="gallery-block__actions">
          <button className="admin-button admin-button--primary" type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            {uploading ? "Nahrávám..." : "Nahrát fotky"}
          </button>
          <input
            ref={fileInputRef}
            className="sr-only"
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => void handleUpload(event.target.files)}
          />
        </div>
      </div>

      {error ? <div className="admin-banner admin-banner--error">{error}</div> : null}

      {photos.length ? (
        <div className="gallery-grid">
          {photos.map((photo) => {
            const isActive = activePhotoId === photo.id;
            return (
              <button key={photo.id} type="button" className={`gallery-card ${isActive ? "gallery-card--active" : ""}`} onClick={() => setActivePhotoId(photo.id)}>
                <div className="gallery-card__accent" />
                <div className="gallery-card__image">
                  <img src={getProvozGalleryPhotoDownloadUrl(site.cisloProvozu, photo.id)} alt={photo.title || photo.fileName} />
                </div>
                <div className="gallery-card__body">
                  <div className="gallery-card__topline">
                    <span className="gallery-card__kind">
                      <strong>{photo.title ? "Fotka" : "Soubor"}</strong>
                    </span>
                    <div className="gallery-card__meta">
                      <strong>{photo.title || photo.fileName}</strong>
                      <small>{photo.description || "Bez popisu"}</small>
                    </div>
                  </div>
                  <div className="gallery-card__facts">
                    <span>{formatFileSize(photo.size)}</span>
                    <span>{formatDateTime(photo.uploadedAt)}</span>
                  </div>
                  <div className="gallery-card__actions">
                    <span className="admin-button admin-button--tiny">Otevřít</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="gallery-empty">Galerie je zatím prázdná.</div>
      )}

      {activePhoto ? (
        <div className="gallery-modal-overlay" role="presentation" onClick={() => setActivePhotoId(null)}>
          <div className="gallery-modal" role="dialog" aria-modal="true" aria-labelledby="gallery-modal-title" onClick={(event) => event.stopPropagation()}>
            <div className="gallery-modal__visual">
              <img src={getProvozGalleryPhotoDownloadUrl(site.cisloProvozu, activePhoto.id)} alt={editDraft.title || activePhoto.fileName} />
            </div>
            <div className="gallery-modal__content">
              <div className="gallery-modal__head">
                <div>
                  <h4 id="gallery-modal-title">{activePhoto.title || activePhoto.fileName}</h4>
                  <p>
                    {formatFileSize(activePhoto.size)} · {formatDateTime(activePhoto.uploadedAt)} · {activePhoto.uploadedBy}
                  </p>
                </div>
                <button className="admin-button admin-button--tiny" type="button" onClick={() => setActivePhotoId(null)}>
                  Zavřít
                </button>
              </div>

              <div className="gallery-modal__editor">
                <label className="admin-field">
                  <span>Název fotky</span>
                  <input
                    type="text"
                    value={editDraft.title}
                    onChange={(event) => setEditDraft((current) => ({ ...current, title: event.target.value }))}
                    placeholder="Nepovinný název"
                  />
                </label>
                <label className="admin-field admin-field--full">
                  <span>Popis fotky</span>
                  <textarea
                    rows={4}
                    value={editDraft.description}
                    onChange={(event) => setEditDraft((current) => ({ ...current, description: event.target.value }))}
                    placeholder="Nepovinný popis"
                  />
                </label>
              </div>

              {metaError ? <div className="admin-banner admin-banner--error">{metaError}</div> : null}

              <div className="gallery-modal__actions">
                <button className="admin-button admin-button--primary" type="button" onClick={() => void handleSaveMetadata()} disabled={busyPhotoId === activePhoto.id}>
                  {busyPhotoId === activePhoto.id ? "Ukládám..." : "Uložit"}
                </button>
                <button className="admin-button" type="button" onClick={() => setDeletePrompt(activePhoto)} disabled={busyPhotoId === activePhoto.id}>
                  Smazat
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {deletePrompt ? (
        <div className="gallery-confirm-overlay" role="presentation" onClick={() => setDeletePrompt(null)}>
          <div className="gallery-confirm" role="dialog" aria-modal="true" aria-labelledby="gallery-confirm-title" onClick={(event) => event.stopPropagation()}>
            <div className="gallery-confirm__head">
              <h4 id="gallery-confirm-title">Smazat fotku?</h4>
            </div>
            <p>Fotka <strong>{deletePrompt.title || deletePrompt.fileName}</strong> bude trvale odstraněna z galerie provozu.</p>
            <div className="gallery-confirm__actions">
              <button className="admin-button" type="button" onClick={() => setDeletePrompt(null)} disabled={busyPhotoId === deletePrompt.id}>
                Zrušit
              </button>
              <button className="admin-button admin-button--danger" type="button" onClick={() => void confirmDeletePhoto()} disabled={busyPhotoId === deletePrompt.id}>
                {busyPhotoId === deletePrompt.id ? "Mažu..." : "Smazat"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
