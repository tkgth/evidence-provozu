import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const storeDir = path.resolve(repoRoot, "data", "it-admin");
const galleryPath = path.join(storeDir, "IT_ProvozGallery.json");
const galleryFilesDir = path.join(storeDir, "gallery");
const MAX_GALLERY_IMAGE_SIZE_BYTES = 15 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Map([
  ["image/jpeg", ["jpg", "jpeg"]],
  ["image/png", ["png"]],
  ["image/webp", ["webp"]],
  ["image/gif", ["gif"]],
]);

function now() {
  return new Date().toISOString();
}

function normalizeString(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function normalizeMimeType(value) {
  return normalizeString(value).toLowerCase();
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

async function ensureStoreDir() {
  await fs.mkdir(storeDir, { recursive: true });
  await fs.mkdir(galleryFilesDir, { recursive: true });
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function isUnsafeDisplayName(fileName) {
  const text = normalizeString(fileName);
  if (!text) return true;
  if (text.includes("/") || text.includes("\\") || text.includes("\0")) return true;
  if (text.startsWith(".") || text.endsWith(".")) return true;
  if (text.length > 180) return true;
  if (/[<>:"|?*\u0000-\u001F]/.test(text)) return true;
  const reserved = new Set([
    "con",
    "prn",
    "aux",
    "nul",
    "com1",
    "com2",
    "com3",
    "com4",
    "com5",
    "com6",
    "com7",
    "com8",
    "com9",
    "lpt1",
    "lpt2",
    "lpt3",
    "lpt4",
    "lpt5",
    "lpt6",
    "lpt7",
    "lpt8",
    "lpt9",
  ]);
  return reserved.has(text.toLowerCase());
}

function splitFileName(fileName) {
  const safeDisplayName = normalizeString(fileName);
  const extension = path.extname(safeDisplayName).replace(/^\./, "").toLowerCase();
  return {
    displayName: safeDisplayName,
    extension,
  };
}

function assertImageAllowed(fileName, mimeType, size) {
  const normalizedMimeType = normalizeMimeType(mimeType);
  const { displayName, extension } = splitFileName(fileName);
  if (isUnsafeDisplayName(displayName)) {
    const error = new Error("Gallery file name is not allowed.");
    error.statusCode = 400;
    throw error;
  }
  if (!ALLOWED_IMAGE_TYPES.has(normalizedMimeType)) {
    const error = new Error("Gallery file type is not allowed.");
    error.statusCode = 400;
    throw error;
  }
  if (!extension || !ALLOWED_IMAGE_TYPES.get(normalizedMimeType).includes(extension)) {
    const error = new Error("Gallery file extension does not match the declared file type.");
    error.statusCode = 400;
    throw error;
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_GALLERY_IMAGE_SIZE_BYTES) {
    const error = new Error("Gallery image size is not allowed.");
    error.statusCode = 400;
    throw error;
  }
}

function galleryStorageName(id, fileName, mimeType) {
  const extension = path.extname(normalizeString(fileName)).replace(/^\./, "").toLowerCase();
  const allowedExtensions = ALLOWED_IMAGE_TYPES.get(normalizeMimeType(mimeType)) ?? [];
  const resolvedExtension = allowedExtensions.includes(extension) ? extension : allowedExtensions[0] ?? "";
  return resolvedExtension ? `${id}.${resolvedExtension}` : id;
}

function galleryFilePath(record) {
  return path.join(galleryFilesDir, record.storageName);
}

function normalizeGalleryRecord(raw) {
  return {
    id: normalizeString(raw?.id) || crypto.randomUUID(),
    sourceKey: normalizeString(raw?.sourceKey),
    fileName: normalizeString(raw?.fileName) || "gallery-image",
    mimeType: normalizeString(raw?.mimeType) || "application/octet-stream",
    size: Math.max(0, Number(raw?.size) || 0),
    uploadedAt: normalizeString(raw?.uploadedAt) || now(),
    uploadedBy: normalizeString(raw?.uploadedBy) || "UI user",
    title: normalizeString(raw?.title),
    description: normalizeString(raw?.description),
    storageName: normalizeString(raw?.storageName) || galleryStorageName(raw?.id, raw?.fileName, raw?.mimeType),
  };
}

function base64ToBuffer(value) {
  const text = normalizeString(value);
  if (!text) return Buffer.alloc(0);
  return Buffer.from(text, "base64");
}

export async function loadGalleryItems() {
  await ensureStoreDir();
  const raw = await readJson(galleryPath, []);
  if (!Array.isArray(raw)) return [];
  const normalized = [];
  for (const entry of raw) {
    if (!isObject(entry)) continue;
    try {
      normalized.push(normalizeGalleryRecord(entry));
    } catch {
      continue;
    }
  }
  return normalized.sort((left, right) => String(right.uploadedAt).localeCompare(String(left.uploadedAt)));
}

export async function saveGalleryItems(items) {
  await ensureStoreDir();
  const normalized = Array.isArray(items) ? items.map((entry) => normalizeGalleryRecord(entry)) : [];
  await writeJson(galleryPath, normalized);
  return normalized;
}

export async function loadGalleryForSource(sourceKey) {
  const items = await loadGalleryItems();
  return items.filter((entry) => entry.sourceKey === sourceKey).map(({ storageName, ...publicRecord }) => publicRecord);
}

export async function readGalleryBuffer(sourceKey, photoId) {
  const items = await loadGalleryItems();
  const record = items.find((entry) => entry.sourceKey === sourceKey && entry.id === photoId) ?? null;
  if (!record) return null;
  const buffer = await fs.readFile(galleryFilePath(record));
  return { record, buffer };
}

export async function storeGalleryPhotos(sourceKey, uploads, uploadedBy) {
  const existing = await loadGalleryItems();
  const nextItems = [...existing];
  const created = [];
  const writtenFiles = [];
  const actor = normalizeString(uploadedBy) || "UI user";

  try {
    for (const upload of Array.isArray(uploads) ? uploads : []) {
      const id = crypto.randomUUID();
      const fileName = normalizeString(upload?.fileName) || "gallery-image";
      const mimeType = normalizeMimeType(upload?.mimeType) || "application/octet-stream";
      const size = Number(upload?.size) || 0;
      assertImageAllowed(fileName, mimeType, size);
      const title = normalizeString(upload?.title);
      const description = normalizeString(upload?.description);
      const record = normalizeGalleryRecord({
        id,
        sourceKey,
        fileName,
        mimeType,
        size,
        uploadedAt: now(),
        uploadedBy: actor,
        title,
        description,
        storageName: galleryStorageName(id, fileName, mimeType),
      });

      const buffer = base64ToBuffer(upload?.contentBase64);
      if (buffer.byteLength !== size) {
        const error = new Error("Gallery image size does not match the uploaded content.");
        error.statusCode = 400;
        throw error;
      }
      await fs.writeFile(galleryFilePath(record), buffer);
      writtenFiles.push(record.storageName);
      created.push(record);
      nextItems.push(record);
    }
    await saveGalleryItems(nextItems);
    return created;
  } catch (error) {
    await Promise.all(
      writtenFiles.map((name) => fs.rm(path.join(galleryFilesDir, name), { force: true }).catch(() => {})),
    );
    throw error;
  }
}

export async function updateGalleryPhoto(sourceKey, photoId, patch) {
  const items = await loadGalleryItems();
  const index = items.findIndex((entry) => entry.sourceKey === sourceKey && entry.id === photoId);
  if (index < 0) return null;

  const current = items[index];
  const next = normalizeGalleryRecord({
    ...current,
    title: patch?.title ?? current.title,
    description: patch?.description ?? current.description,
  });

  items[index] = next;
  await saveGalleryItems(items);
  return next;
}

export async function deleteGalleryPhoto(sourceKey, photoId) {
  const items = await loadGalleryItems();
  const index = items.findIndex((entry) => entry.sourceKey === sourceKey && entry.id === photoId);
  if (index < 0) return null;

  const [removed] = items.splice(index, 1);
  await fs.rm(galleryFilePath(removed), { force: true });
  await saveGalleryItems(items);
  return removed;
}
