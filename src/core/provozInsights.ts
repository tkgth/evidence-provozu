import type { Provoz } from "./types";
import type { ProvozCardDetailResponse, ProvozCardMissingField } from "./provozCardMeta";
import type { ProvozGalleryPhotoMetadata } from "./provozGalleryMeta";

export type TechFreshnessState = "aktuální" | "zkontrolovat" | "stará";
export type TechFilterKey =
  | "all"
  | "ready"
  | "review"
  | "incomplete"
  | "missing-contact"
  | "missing-address"
  | "no-gallery"
  | "no-attachments"
  | "stale";

export interface TechIssueSummary {
  key: string;
  label: string;
  details: string;
  sectionKey: string | null;
}

export interface ProvozTechSnapshot {
  sourceKey: string;
  updatedAt: string | null;
  updatedBy: string | null;
  ageDays: number | null;
  freshness: TechFreshnessState;
  missingRequiredCount: number;
  missingRequiredFields: ProvozCardMissingField[];
  contactMissing: boolean;
  addressMissing: boolean;
  galleryCount: number;
  attachmentCount: number;
  issueCount: number;
  issues: TechIssueSummary[];
  ready: boolean;
  needsReview: boolean;
  firstProblemSectionKey: string | null;
}

function hasText(value: string | null | undefined) {
  return typeof value === "string" && value.trim().length > 0;
}

function getAddress(site: Provoz) {
  return [site.ulice, site.mesto, site.psc, site.kraj].map((part) => part.trim()).filter(Boolean).join(", ");
}

function getAgeDays(updatedAt: string | null): number | null {
  if (!updatedAt) return null;
  const parsed = new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) return null;
  const age = Math.floor((Date.now() - parsed.getTime()) / 86_400_000);
  return Number.isFinite(age) ? Math.max(0, age) : null;
}

function getFreshness(updatedAt: string | null): TechFreshnessState {
  const ageDays = getAgeDays(updatedAt);
  if (ageDays === null) return "stará";
  if (ageDays <= 30) return "aktuální";
  if (ageDays <= 90) return "zkontrolovat";
  return "stará";
}

function uniqueBy<T>(items: T[], getKey: (item: T) => string) {
  const seen = new Set<string>();
  const next: T[] = [];
  for (const item of items) {
    const key = getKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(item);
  }
  return next;
}

export function buildProvozTechSnapshot(
  site: Provoz,
  card: ProvozCardDetailResponse | null,
  galleryPhotos: ProvozGalleryPhotoMetadata[] = [],
): ProvozTechSnapshot {
  const missingRequiredFields = card?.completion.missingRequiredFields ?? [];
  const contactMissing = !hasText(site.email) && !hasText(site.mobil);
  const addressMissing = !hasText(getAddress(site));
  const galleryCount = galleryPhotos.length;
  const attachmentCount = card?.attachments.length ?? 0;
  const freshness = getFreshness(card?.updatedAt ?? null);
  const ageDays = getAgeDays(card?.updatedAt ?? null);
  const firstProblemSectionKey = missingRequiredFields[0]?.sectionKey ?? null;

  const issues: TechIssueSummary[] = [];

  if (missingRequiredFields.length) {
    issues.push({
      key: "missing-required",
      label: "Chybí povinná pole",
      details: `${missingRequiredFields.length} povinných údajů není vyplněno`,
      sectionKey: firstProblemSectionKey,
    });
  }

  if (contactMissing) {
    issues.push({
      key: "missing-contact",
      label: "Chybí kontakt",
      details: "Chybí e-mail i mobil",
      sectionKey: "itContact",
    });
  }

  if (addressMissing) {
    issues.push({
      key: "missing-address",
      label: "Chybí adresa",
      details: "Adresa není k dispozici v importu",
      sectionKey: null,
    });
  }

  if (galleryCount === 0) {
    issues.push({
      key: "missing-gallery",
      label: "Prázdná galerie",
      details: "Nebyla nahraná žádná fotografie",
      sectionKey: "network",
    });
  }

  if (attachmentCount === 0) {
    issues.push({
      key: "missing-attachments",
      label: "Bez příloh",
      details: "Na provozu nejsou žádné přílohy",
      sectionKey: firstProblemSectionKey,
    });
  }

  if (freshness !== "aktuální") {
    issues.push({
      key: "stale-data",
      label: freshness === "stará" ? "Staré údaje" : "Zkontrolovat",
      details:
        freshness === "stará"
          ? "Data jsou delší dobu beze změny"
          : "Data byla změněna před delší dobou",
      sectionKey: firstProblemSectionKey,
    });
  }

  const issueCount = issues.length;
  const ready = issueCount === 0;
  const needsReview = !ready && freshness !== "stará";

  return {
    sourceKey: card?.sourceKey ?? site.cisloProvozu,
    updatedAt: card?.updatedAt ?? null,
    updatedBy: card?.updatedBy ?? null,
    ageDays,
    freshness,
    missingRequiredCount: missingRequiredFields.length,
    missingRequiredFields,
    contactMissing,
    addressMissing,
    galleryCount,
    attachmentCount,
    issueCount,
    issues: uniqueBy(issues, (issue) => issue.key),
    ready,
    needsReview,
    firstProblemSectionKey,
  };
}

export function matchesTechFilter(snapshot: ProvozTechSnapshot | null, filter: TechFilterKey) {
  if (filter === "all") return true;
  if (!snapshot) return false;

  switch (filter) {
    case "ready":
      return snapshot.ready;
    case "review":
      return snapshot.needsReview;
    case "incomplete":
      return snapshot.missingRequiredCount > 0;
    case "missing-contact":
      return snapshot.contactMissing;
    case "missing-address":
      return snapshot.addressMissing;
    case "no-gallery":
      return snapshot.galleryCount === 0;
    case "no-attachments":
      return snapshot.attachmentCount === 0;
    case "stale":
      return snapshot.freshness === "stará";
    default:
      return true;
  }
}
