import { useEffect, useMemo, useRef, useState } from "react";
import type { Provoz } from "../../core/types";
import {
  buildCardCompletionSummary,
  type ProvozCardDetailResponse,
  type ProvozCardAttachmentMetadata,
  type ProvozCardFieldDefinition,
  type ProvozCardFieldValue,
} from "../../core/provozCardMeta";
import { loadProvozCard, saveProvozCard } from "../../data/provozCardApi";
import {
  deleteProvozCardAttachment,
  getProvozCardAttachmentDownloadUrl,
  uploadProvozCardAttachments,
  type ProvozCardAttachmentUploadPayload,
} from "../../data/provozAttachmentApi";
import { Icon } from "../../ui/Icon";
import { SectionPlaceholder } from "../site-detail-sections/SectionPlaceholder";

interface ProvozCardEditorProps {
  site: Provoz;
}

function renderDisplayValue(field: ProvozCardFieldDefinition, value: ProvozCardFieldValue) {
  if (field.type === "boolean") return value ? "Ano" : "Ne";
  if (field.type === "date") return typeof value === "string" && value ? value : "Neuvedeno";
  if (typeof value === "string" && value) return value;
  return "Neuvedeno";
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatFileSize(size: number) {
  if (!Number.isFinite(size) || size <= 0) return "0 B";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} kB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAttachmentDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function getAttachmentKindLabel(attachment: ProvozCardAttachmentMetadata) {
  const mime = attachment.mimeType.toLowerCase();
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("image/")) return "Obrázek";
  if (mime.includes("spreadsheet") || /\.(xlsx|xls)$/i.test(attachment.fileName)) return "Tabulka";
  if (mime.includes("word") || /\.(docx|doc)$/i.test(attachment.fileName)) return "Dokument";
  if (mime === "text/plain" || /\.(txt)$/i.test(attachment.fileName)) return "Text";
  return "Ostatní";
}

function getAttachmentKindKey(attachment: ProvozCardAttachmentMetadata) {
  const kind = getAttachmentKindLabel(attachment);
  if (kind === "PDF") return "pdf";
  if (kind === "Obrázek") return "image";
  if (kind === "Tabulka") return "table";
  if (kind === "Dokument") return "document";
  if (kind === "Text") return "text";
  return "other";
}

function isDateValue(value: string) {
  return !value || /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isFilled(value: ProvozCardFieldValue) {
  if (typeof value === "string") return value.trim().length > 0;
  return value !== null && value !== undefined;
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

function groupAttachmentsByField(attachments: ProvozCardAttachmentMetadata[]) {
  const sectionAttachments = attachments.filter((attachment) => !attachment.fieldKey);
  const byField = new Map<string, ProvozCardAttachmentMetadata[]>();
  for (const attachment of attachments) {
    if (!attachment.fieldKey) continue;
    const current = byField.get(attachment.fieldKey) ?? [];
    byField.set(attachment.fieldKey, [...current, attachment]);
  }
  return { sectionAttachments, byField };
}

function getAttachmentFieldLabel(fieldKey: string, fields: ProvozCardFieldDefinition[]) {
  return fields.find((field) => field.key === fieldKey)?.label ?? fieldKey;
}

type AttachmentDeletePrompt = {
  attachment: ProvozCardAttachmentMetadata;
  sectionTitle: string;
  fieldLabel: string | null;
};

export function ProvozCardEditor({ site }: ProvozCardEditorProps) {
  const [card, setCard] = useState<ProvozCardDetailResponse | null>(null);
  const [draftValues, setDraftValues] = useState<Record<string, ProvozCardFieldValue>>({});
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState<string | null>(null);
  const [attachmentTargets, setAttachmentTargets] = useState<Record<string, string>>({});
  const [deletePrompt, setDeletePrompt] = useState<AttachmentDeletePrompt | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError(null);
        setAttachmentError(null);
        const nextCard = await loadProvozCard(site.cisloProvozu);
        if (cancelled) return;
        setCard(nextCard);
        setDraftValues(nextCard.values);
        setEditing(false);
        setAttachmentTargets((current) => {
          const nextTargets: Record<string, string> = {};
          for (const section of nextCard.sections) {
            nextTargets[section.key] = current[section.key] ?? "";
          }
          return nextTargets;
        });
      } catch (loadError) {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : "Kartu provozu se nepodařilo načíst.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [site.cisloProvozu]);

  const fieldsBySection = useMemo(() => {
    const map = new Map<string, ProvozCardFieldDefinition[]>();
    for (const field of card?.fieldDefinitions ?? []) {
      const current = map.get(field.sectionKey) ?? [];
      map.set(field.sectionKey, [...current, field]);
    }
    for (const [sectionKey, fields] of map.entries()) {
      map.set(
        sectionKey,
        [...fields].sort((left, right) => {
          if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
          return left.label.localeCompare(right.label, "cs");
        })
      );
    }
    return map;
  }, [card?.fieldDefinitions]);

  const visibleSections = card?.sections ?? [];
  const completion = useMemo(() => {
    if (!card) return null;
    return buildCardCompletionSummary(card.sections, card.fieldDefinitions, draftValues);
  }, [card, draftValues]);

  const attachmentsBySection = useMemo(() => {
    const map = new Map<string, ProvozCardAttachmentMetadata[]>();
    for (const section of card?.attachments ?? []) {
      const current = map.get(section.sectionKey) ?? [];
      map.set(section.sectionKey, [...current, section]);
    }
    return map;
  }, [card?.attachments]);

  function handleFieldChange(field: ProvozCardFieldDefinition, nextValue: ProvozCardFieldValue) {
    setDraftValues((current) => ({ ...current, [field.key]: nextValue }));
  }

  function validate(values: Record<string, ProvozCardFieldValue>) {
    const nextErrors: Record<string, string> = {};
    for (const field of card?.fieldDefinitions ?? []) {
      if (!field.enabled) continue;
      const value = values[field.key];
      if (field.required && !isFilled(value)) {
        nextErrors[field.key] = "Pole je povinné.";
        continue;
      }
      if (field.type === "date" && typeof value === "string" && !isDateValue(value)) {
        nextErrors[field.key] = "Datum musí být ve formátu YYYY-MM-DD.";
        continue;
      }
      if (field.type === "select" && typeof value === "string" && value && field.selectOptions.length) {
        const allowed = field.selectOptions.some((option) => option.value === value);
        if (!allowed) {
          nextErrors[field.key] = "Vybraná hodnota není v seznamu povolených možností.";
        }
      }
    }
    return nextErrors;
  }

  async function handleSave() {
    if (!card) return;
    const nextErrors = validate(draftValues);
    if (Object.keys(nextErrors).length) {
      setError("Zkontrolujte povinná pole a datové formáty.");
      return;
    }

    try {
      setSaving(true);
      setError(null);
      const nextCard = await saveProvozCard(site.cisloProvozu, draftValues);
      setCard(nextCard);
      setDraftValues(nextCard.values);
      setEditing(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Kartu provozu se nepodařilo uložit.");
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    if (!card) return;
    setDraftValues(card.values);
    setEditing(false);
    setError(null);
    setAttachmentError(null);
  }

  function openAttachmentPicker(sectionKey: string) {
    fileInputRefs.current[sectionKey]?.click();
  }

  async function handleAttachmentFiles(sectionKey: string, files: FileList | null) {
    if (!card || !files || !files.length) return;
    const fieldKey = attachmentTargets[sectionKey] || "";

    try {
      setAttachmentUploading(sectionKey);
      setAttachmentError(null);
      const uploads: ProvozCardAttachmentUploadPayload[] = await Promise.all(
        Array.from(files).map(async (file) => ({
          sectionKey,
          fieldKey: fieldKey || null,
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          contentBase64: await readFileAsBase64(file),
        })),
      );
      const nextCard = await uploadProvozCardAttachments(site.cisloProvozu, uploads);
      setCard(nextCard);
      if (!editing) {
        setDraftValues(nextCard.values);
      }
    } catch (uploadError) {
      setAttachmentError(uploadError instanceof Error ? uploadError.message : "Přílohy se nepodařilo nahrát.");
    } finally {
      setAttachmentUploading(null);
      const input = fileInputRefs.current[sectionKey];
      if (input) input.value = "";
    }
  }

  async function confirmDeleteAttachment() {
    if (!card || !deletePrompt) return;

    try {
      setAttachmentUploading(deletePrompt.attachment.id);
      setAttachmentError(null);
      const nextCard = await deleteProvozCardAttachment(site.cisloProvozu, deletePrompt.attachment.id);
      setCard(nextCard);
      if (!editing) {
        setDraftValues(nextCard.values);
      }
      setDeletePrompt(null);
    } catch (deleteError) {
      setAttachmentError(deleteError instanceof Error ? deleteError.message : "Přílohu se nepodařilo odstranit.");
    } finally {
      setAttachmentUploading(null);
    }
  }

  function renderAttachmentItem(attachment: ProvozCardAttachmentMetadata) {
    const isBusy = attachmentUploading === attachment.id;
    const attachmentKindLabel = getAttachmentKindLabel(attachment);
    return (
      <article key={attachment.id} className="attachment-item">
        <div className="attachment-item__meta">
          <div className="attachment-item__title-row">
            <span className={`attachment-kind attachment-kind--${getAttachmentKindKey(attachment)}`}>{attachmentKindLabel}</span>
            <strong title={attachment.fileName}>{attachment.fileName}</strong>
          </div>
          <small>
            {attachment.mimeType} · {formatFileSize(attachment.size)} · {formatAttachmentDate(attachment.uploadedAt)}
            {attachment.uploadedBy ? ` · ${attachment.uploadedBy}` : ""}
          </small>
        </div>
        <div className="attachment-item__actions">
          <a
            className="admin-button admin-button--tiny"
            href={getProvozCardAttachmentDownloadUrl(site.cisloProvozu, attachment.id)}
            target="_blank"
            rel="noreferrer"
          >
            Otevřít / stáhnout
          </a>
          <button
            className="admin-button admin-button--tiny"
            type="button"
            onClick={() => {
              setAttachmentError(null);
              setDeletePrompt({
                attachment,
                sectionTitle: card?.sections.find((section) => section.key === attachment.sectionKey)?.title ?? attachment.sectionKey,
                fieldLabel: attachment.fieldKey ? getAttachmentFieldLabel(attachment.fieldKey, card?.fieldDefinitions ?? []) : null,
              });
            }}
            disabled={isBusy}
          >
            {isBusy ? "Mažu..." : "Smazat"}
          </button>
        </div>
      </article>
    );
  }

  if (loading) {
    return <div className="empty-state">Načítám rozšiřující kartu provozu...</div>;
  }

  if (!card) {
    return <div className="empty-state">{error ?? "Karta provozu není k dispozici."}</div>;
  }

  if (!visibleSections.length) {
    return (
      <div className="section-stack">
        {visibleSections.map((section) => (
          <SectionPlaceholder key={section.key} title={section.title} description={section.description} />
        ))}
      </div>
    );
  }

  return (
    <div className="card-editor">
      <div className="card-editor-toolbar">
        <div>
          <span className="eyebrow">Karta provozu</span>
          <h3>Metadata-driven sekce</h3>
          <p>
            Poslední změna: {formatDateTime(card.updatedAt)} {card.updatedBy ? `· ${card.updatedBy}` : ""}
            {card.lastChangedFields.length ? ` · ${card.lastChangedFields.join(", ")}` : ""}
          </p>
          {completion ? (
            <div className="card-completion-summary" aria-label="Souhrn dokončenosti karty">
              <span className="status-chip status-chip--good">
                Dokončenost {completion.completionPercent} %
              </span>
              <span>
                Vyplněno {completion.filledRequired} z {completion.totalRequired} povinných polí
              </span>
              {completion.missingRequiredFields.length ? (
                <span className="card-completion-summary__missing">
                  Chybí {completion.missingRequiredFields.length} povinných polí
                </span>
              ) : (
                <span className="card-completion-summary__missing">Všechna povinná pole jsou vyplněna.</span>
              )}
            </div>
          ) : null}
        </div>
        <div className="action-row">
          {editing ? (
            <>
              <button className="admin-button" type="button" onClick={handleCancel} disabled={saving}>
                Zrušit
              </button>
              <button className="admin-button admin-button--primary" type="button" onClick={handleSave} disabled={saving}>
                {saving ? "Ukládám..." : "Uložit kartu"}
              </button>
            </>
          ) : (
            <button className="admin-button admin-button--primary" type="button" onClick={() => setEditing(true)}>
              Upravit kartu
            </button>
          )}
        </div>
      </div>

      {error ? <div className="admin-banner admin-banner--error">{error}</div> : null}
      {attachmentError ? <div className="admin-banner admin-banner--error">{attachmentError}</div> : null}

      <div className="section-stack">
        {visibleSections.map((section) => {
          const fields = fieldsBySection.get(section.key) ?? [];
          const activeFields = fields.filter((field) => field.enabled);
          const sectionAttachments = attachmentsBySection.get(section.key) ?? [];
          const { sectionAttachments: unassignedAttachments, byField } = groupAttachmentsByField(sectionAttachments);
          const hasFields = activeFields.length > 0;
          const hasAttachments = sectionAttachments.length > 0;
          if (!hasFields && !hasAttachments) {
            const description = fields.length
              ? `${section.description} V této verzi jsou všechna pole v sekci vypnutá.`
              : section.description;
            return <SectionPlaceholder key={section.key} title={section.title} description={description} />;
          }

          const sectionCompletion = completion?.sections.find((entry) => entry.sectionKey === section.key);
          const statusText = hasFields
            ? sectionCompletion?.status ?? "prázdná"
            : hasAttachments
              ? "přílohy"
              : "prázdná";
          const sectionStatusClass =
            hasFields && sectionCompletion?.status === "hotovo"
              ? "section-status--good"
              : hasFields && sectionCompletion?.status === "rozpracováno"
                ? "section-status--warn"
                : hasAttachments
                  ? "section-status--good"
                  : "section-status--muted";
          const attachmentTarget = attachmentTargets[section.key] ?? "";

          return (
            <section key={section.key} className={`section-card ${hasAttachments ? "section-card--attached" : ""}`}>
              <div className="section-head">
                <div>
                  <h3>
                    <Icon name="section" className="inline-icon--section" /> {section.title}
                  </h3>
                  <p>{section.description}</p>
                </div>
                <div className="section-head-meta">
                  <span className={`section-status ${sectionStatusClass}`}>{statusText}</span>
                  <small>
                    {hasFields && sectionCompletion ? `${sectionCompletion.filledRequired}/${sectionCompletion.totalRequired} povinných` : "bez polí"}
                    {hasAttachments ? ` · ${sectionAttachments.length} příloh` : ""}
                  </small>
                </div>
              </div>

              <div className="section-actions">
                {hasFields ? (
                  <label className="section-attachment-target">
                    <span>Směr přílohy</span>
                    <select
                      value={attachmentTarget}
                      onChange={(event) =>
                        setAttachmentTargets((current) => ({ ...current, [section.key]: event.target.value }))
                      }
                    >
                      <option value="">Sekce</option>
                      {activeFields.map((field) => (
                        <option key={field.id} value={field.key}>
                          {field.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <button
                  className="admin-button admin-button--tiny"
                  type="button"
                  onClick={() => openAttachmentPicker(section.key)}
                  disabled={attachmentUploading === section.key}
                >
                  {attachmentUploading === section.key ? "Nahrávám..." : "Nahrát přílohy"}
                </button>
                <input
                  ref={(element) => {
                    fileInputRefs.current[section.key] = element;
                  }}
                  type="file"
                  multiple
                  className="sr-only"
                  onChange={(event) => void handleAttachmentFiles(section.key, event.target.files)}
                />
              </div>

              {hasFields ? (
                <div className="card-field-grid">
                  {activeFields.map((field) => {
                    const value = draftValues[field.key];
                    return (
                      <label key={field.id} className={`card-field card-field--${field.type}`}>
                        <span>
                          {field.label}
                          {field.required ? " *" : ""}
                        </span>
                        {editing ? (
                          <>
                            {field.type === "textarea" ? (
                              <textarea
                                value={typeof value === "string" ? value : ""}
                                placeholder={field.placeholder}
                                onChange={(event) => handleFieldChange(field, event.target.value)}
                              />
                            ) : field.type === "boolean" ? (
                              <input
                                type="checkbox"
                                checked={Boolean(value)}
                                onChange={(event) => handleFieldChange(field, event.target.checked)}
                              />
                            ) : field.type === "date" ? (
                              <input
                                type="date"
                                value={typeof value === "string" ? value : ""}
                                placeholder={field.placeholder}
                                onChange={(event) => handleFieldChange(field, event.target.value)}
                              />
                            ) : field.type === "select" ? (
                              <select
                                value={typeof value === "string" ? value : ""}
                                onChange={(event) => handleFieldChange(field, event.target.value)}
                              >
                                <option value="">Vyberte</option>
                                {field.selectOptions.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={typeof value === "string" ? value : ""}
                                placeholder={field.placeholder}
                                onChange={(event) => handleFieldChange(field, event.target.value)}
                              />
                            )}
                            {field.helpText ? <small>{field.helpText}</small> : null}
                          </>
                        ) : (
                          <strong>{renderDisplayValue(field, value)}</strong>
                        )}
                      </label>
                    );
                  })}
                </div>
              ) : null}

              {hasFields && sectionCompletion?.missingRequiredFields.length ? (
                <div className="section-missing">
                  <strong>Chybí:</strong>
                  <span>{sectionCompletion.missingRequiredFields.map((field) => field.label).join(", ")}</span>
                </div>
              ) : hasFields && sectionCompletion && sectionCompletion.totalRequired > 0 ? (
                <div className="section-missing section-missing--good">
                  <strong>V pořádku:</strong>
                  <span>Všechna povinná pole jsou vyplněna.</span>
                </div>
              ) : null}

              {unassignedAttachments.length ? (
                <div className="section-attachments">
                  <div className="section-attachments__head">
                    <strong>Přílohy sekce</strong>
                    <span>{unassignedAttachments.length} souborů</span>
                  </div>
                  <div className="section-attachments__list">
                    {unassignedAttachments.map((attachment) => renderAttachmentItem(attachment))}
                  </div>
                </div>
              ) : null}

              {fields
                .filter((field) => (byField.get(field.key) ?? []).length > 0)
                .map((field) => {
                  const fieldAttachments = byField.get(field.key) ?? [];
                  return (
                    <div key={field.key} className="section-attachments section-attachments--field">
                      <div className="section-attachments__head">
                        <strong>{field.label}</strong>
                        <span>{fieldAttachments.length} souborů</span>
                      </div>
                      <div className="section-attachments__list">
                        {fieldAttachments.map((attachment) => renderAttachmentItem(attachment))}
                      </div>
                    </div>
                  );
                })}
            </section>
          );
        })}
      </div>
      {deletePrompt ? (
        <div className="attachment-confirm-overlay" role="presentation" onClick={() => setDeletePrompt(null)}>
          <div
            className="attachment-confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="attachment-confirm-title"
            aria-describedby="attachment-confirm-description"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="attachment-confirm__head">
              <span className="eyebrow">Potvrdit smazání</span>
              <h4 id="attachment-confirm-title">Smazat přílohu?</h4>
            </div>
            <p id="attachment-confirm-description">
              Příloha <strong>{deletePrompt.attachment.fileName}</strong>
              {deletePrompt.fieldLabel ? ` v poli ${deletePrompt.fieldLabel}` : ""} v sekci{" "}
              <strong>{deletePrompt.sectionTitle}</strong> bude trvale odstraněna z provozu{" "}
              <strong>{site.cisloProvozu}</strong>.
            </p>
            <div className="attachment-confirm__meta">
              <span>{getAttachmentKindLabel(deletePrompt.attachment)}</span>
              <span>{formatFileSize(deletePrompt.attachment.size)}</span>
              <span>{formatAttachmentDate(deletePrompt.attachment.uploadedAt)}</span>
            </div>
            {attachmentError ? <div className="attachment-confirm__error">{attachmentError}</div> : null}
            <div className="attachment-confirm__actions">
              <button className="admin-button" type="button" onClick={() => setDeletePrompt(null)} disabled={attachmentUploading === deletePrompt.attachment.id}>
                Zrušit
              </button>
              <button
                className="admin-button admin-button--danger"
                type="button"
                onClick={() => void confirmDeleteAttachment()}
                disabled={attachmentUploading === deletePrompt.attachment.id}
              >
                {attachmentUploading === deletePrompt.attachment.id ? "Mažu..." : "Smazat"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
