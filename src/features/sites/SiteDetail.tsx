import { useEffect, useMemo, useState } from "react";
import type { Provoz } from "../../core/types";
import type {
  ProvozCardAttachmentMetadata,
  ProvozCardDetailResponse,
  ProvozCardFieldDefinition,
  ProvozCardFieldValue,
} from "../../core/provozCardMeta";
import { loadProvozCard } from "../../data/provozCardApi";
import { Icon } from "../../ui/Icon";
import { ProvozGallery } from "../site-gallery/ProvozGallery";

interface SiteDetailProps {
  site?: Provoz | null;
}

function buildAddress(site: Provoz) {
  return [site.ulice, site.mesto, site.psc, site.kraj].map((part) => part.trim()).filter(Boolean).join(", ");
}

function formatDate(value: string | null) {
  if (!value) return "Nezadáno";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("cs-CZ", { dateStyle: "medium" }).format(parsed);
}

function mapHref(address: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function mapEmbedHref(address: string) {
  return `https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed`;
}

function renderFieldValue(field: ProvozCardFieldDefinition, value: ProvozCardFieldValue) {
  if (field.type === "boolean") return value ? "Ano" : "Ne";
  if (field.type === "date") return typeof value === "string" && value ? formatDate(value) : "Neuvedeno";
  if (typeof value === "string" && value.trim()) return value;
  return "Neuvedeno";
}

function formatFileSize(size: number) {
  if (!Number.isFinite(size) || size <= 0) return "0 B";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} kB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentKindLabel(attachment: ProvozCardAttachmentMetadata) {
  const mime = attachment.mimeType.toLowerCase();
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("image/")) return "Obrázek";
  if (mime.includes("spreadsheet") || /\.(xlsx|xls)$/i.test(attachment.fileName)) return "Tabulka";
  if (mime.includes("word") || /\.(docx|doc)$/i.test(attachment.fileName)) return "Dokument";
  return "Soubor";
}

export function SiteDetail({ site }: SiteDetailProps) {
  const [card, setCard] = useState<ProvozCardDetailResponse | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!site) return;
      try {
        setCardLoading(true);
        setCardError(null);
        const nextCard = await loadProvozCard(site.cisloProvozu);
        if (cancelled) return;
        setCard(nextCard);
      } catch (loadError) {
        if (cancelled) return;
        setCard(null);
        setCardError(loadError instanceof Error ? loadError.message : "Kartu provozu se nepodařilo načíst.");
      } finally {
        if (!cancelled) setCardLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [site]);

  const sections = useMemo(() => card?.sections ?? [], [card]);

  if (!site) {
    return <div className="detail-empty">Žádný provoz není k dispozici.</div>;
  }

  const address = buildAddress(site);
  const hasAddress = address.length > 0;
  const mapUrl = hasAddress ? mapHref(address) : null;
  const embedUrl = hasAddress ? mapEmbedHref(address) : null;

  return (
    <div className="detail-panel">
      <section className="detail-hero detail-vizitka">
        <div className="detail-vizitka__main">
          <div>
            <p className="eyebrow" id="siteMeta">
              Provoz
            </p>
            <h2 id="siteTitle">
              {site.cisloProvozu} | {site.nazevKlientaProvozu}
            </h2>
            <a className="address-link" id="siteAddress" href={mapUrl ?? "#"} target="_blank" rel="noreferrer">
              <Icon name="mapPin" />
              <span>{hasAddress ? address : "Adresa není uvedená."}</span>
            </a>
            <div className="manager-strip">
              <span id="areaManagerName">{site.oblastniManazer || "Oblastní manažer nezadán"}</span>
              {site.mobil ? (
                <a id="areaManagerPhone" href={`tel:${site.mobil.replace(/\s+/g, "")}`} title="Zavolat oblastnímu manažerovi">
                  <Icon name="phone" />
                  <span>Telefon</span>
                </a>
              ) : null}
              {site.email ? (
                <a id="areaManagerEmail" href={`mailto:${site.email}`} title="Napsat oblastnímu manažerovi">
                  <Icon name="mail" />
                  <span>E-mail</span>
                </a>
              ) : null}
            </div>
          </div>
        </div>

        <aside className="detail-vizitka__aside" aria-label="Mapa provozu">
          <div className="detail-vizitka__map">
            {embedUrl ? (
              <iframe
                id="siteMapFrame"
                title={`Mapa provozu ${site.nazevKlientaProvozu}`}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                src={embedUrl}
              />
            ) : (
              <div className="detail-vizitka__map-empty">
                <Icon name="mapPin" />
                <span>Mapa se zobrazí po doplnění adresy.</span>
              </div>
            )}
          </div>
          {mapUrl ? (
            <a className="map-action" href={mapUrl} target="_blank" rel="noreferrer">
              Otevřít v Google Maps
            </a>
          ) : null}
        </aside>
      </section>

      {cardLoading ? <div className="gallery-empty">Načítám kartu provozu...</div> : null}
      {cardError ? <div className="admin-banner admin-banner--error">{cardError}</div> : null}

      {card ? (
        <section className="basic-detail-panel" aria-label="Základní údaje provozu">
          <div className="section-head">
            <div>
              <p className="eyebrow">Read-only master karta</p>
              <h3>Základní údaje provozu</h3>
            </div>
            <span className="data-source-pill" id="basicDetailNote">
              Čistý přehled dat
            </span>
          </div>

          <div className="detail-row-list">
            <article>
              <strong>Firma</strong>
              <span id="basicFirma">{site.firma || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Číslo provozu</strong>
              <span id="basicCislo">{site.cisloProvozu || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Název provozu</strong>
              <span id="basicNazev">{site.nazevKlientaProvozu || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Adresa</strong>
              <span id="basicAdresa">{hasAddress ? address : "Nezadáno"}</span>
            </article>
            <article>
              <strong>Město / kraj / PSČ</strong>
              <span id="basicMestoKrajPsc">{[site.mesto, site.kraj, site.psc].filter(Boolean).join(" / ") || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Manažer provozu</strong>
              <span id="basicManager">{site.manazerProvozu || "Nezadáno"}</span>
            </article>
            <article>
              <strong>E-mail / mobil</strong>
              <span id="basicContact">{[site.email, site.mobil].filter(Boolean).join(" / ") || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Oblastní manažer</strong>
              <span id="basicOm">{site.oblastniManazer || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Finanční / mzdová účetní</strong>
              <span id="basicFinancePayroll">{[site.financniUcetni, site.mzdovaUcetni].filter(Boolean).join(" / ") || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Hygienik / IČP</strong>
              <span id="basicHygIcp">{[site.hygienik, site.icp].filter(Boolean).join(" / ") || "Nezadáno"}</span>
            </article>
            <article>
              <strong>Datum zahájení</strong>
              <span id="basicStart">{formatDate(site.datumZahajeni)}</span>
            </article>
            <article>
              <strong>Datum ukončení</strong>
              <span id="basicEnd">{formatDate(site.datumUkonceni)}</span>
            </article>
          </div>
        </section>
      ) : null}

      {card ? (
        <div className="section-stack">
          {sections.map((section) => {
            const fields = card.fieldDefinitions.filter((field) => field.enabled && field.sectionKey === section.key);
            const values = fields.filter((field) => {
              const raw = card.values[field.key];
              return typeof raw === "string" ? raw.trim().length > 0 : raw !== null && raw !== undefined;
            });
            const attachments = card.attachments.filter((attachment) => attachment.sectionKey === section.key);

            if (!fields.length && !attachments.length) {
              return (
                <section key={section.key} className="section-card">
                  <div className="section-head">
                    <div>
                      <h3>
                        <Icon name="section" className="inline-icon--section" /> {section.title}
                      </h3>
                      <p>{section.description}</p>
                    </div>
                    <span className="section-status">Připraveno</span>
                  </div>
                  <div className="placeholder-box">
                    <span className="placeholder-dot" />
                    <span>Prostor pro budoucí údaje</span>
                  </div>
                </section>
              );
            }

            const required = fields.filter((field) => field.required);
            const missing = required.filter((field) => {
              const raw = card.values[field.key];
              return typeof raw === "string" ? raw.trim().length === 0 : raw === null || raw === undefined;
            });
            const status =
              missing.length === 0 && required.length > 0
                ? "hotovo"
                : values.length > 0
                  ? "rozpracováno"
                  : "prázdná";

            return (
              <section key={section.key} className={`section-card ${attachments.length ? "section-card--attached" : ""}`}>
                <div className="section-head">
                  <div>
                    <h3>
                      <Icon name="section" className="inline-icon--section" /> {section.title}
                    </h3>
                    <p>{section.description}</p>
                  </div>
                  <div className="section-head-meta">
                    <span className={`section-status ${status === "hotovo" ? "section-status--good" : status === "rozpracováno" ? "section-status--warn" : "section-status--muted"}`}>
                      {status}
                    </span>
                    <small>
                      {required.length ? `${required.length - missing.length}/${required.length} povinných` : "bez polí"}
                      {attachments.length ? ` · ${attachments.length} příloh` : ""}
                    </small>
                  </div>
                </div>

                <div className="card-field-grid">
                  {fields.map((field) => {
                    const value = card.values[field.key];
                    return (
                      <div key={field.key} className="card-field">
                        <span>
                          {field.label}
                          {field.required ? " *" : ""}
                        </span>
                        <strong>{renderFieldValue(field, value)}</strong>
                        {field.helpText ? <small>{field.helpText}</small> : null}
                      </div>
                    );
                  })}
                </div>

                {attachments.length ? (
                  <div className="section-attachments">
                    <div className="section-attachments__head">
                      <strong>Přílohy sekce</strong>
                      <span>{attachments.length} souborů</span>
                    </div>
                    <div className="section-attachments__list">
                      {attachments.map((attachment) => (
                        <article key={attachment.id} className="section-detail-attachment">
                          <div className="section-detail-attachment__meta">
                            <div className="section-detail-attachment__title-row">
                              <strong>{attachment.fileName}</strong>
                              <span className="gallery-card__kind">{getAttachmentKindLabel(attachment)}</span>
                            </div>
                            <small>
                              {attachment.mimeType} · {formatFileSize(attachment.size)} · {formatDate(attachment.uploadedAt)}
                            </small>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : null}

      <ProvozGallery site={site} />
    </div>
  );
}
