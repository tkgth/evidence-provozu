import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildProjectionPayload, projectSourceRowToProjectionItem, syncProjection } from "./provozyProjection.js";
import { SharePointGraphClient } from "./sharepointGraphClient.js";
import { readWorkbookRows } from "./xlsxReader.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const config = {
  port: Number(process.env.PROVOZY_API_PORT ?? 8788),
  workbookPath: process.env.PROVOZY_SOURCE_WORKBOOK_PATH?.trim() || path.resolve(repoRoot, "..", "Kontakty GTH Česká republika – kopie.xlsx"),
  worksheetName: process.env.PROVOZY_WORKSHEET_NAME?.trim() || "GTH Provozy",
  sourceWorkbook: process.env.PROVOZY_SOURCE_WORKBOOK_URL?.trim() || process.env.PROVOZY_SOURCE_WORKBOOK_PATH?.trim() || "local-workbook",
  storagePath: process.env.PROVOZY_ADAPTER_STORAGE_PATH?.trim() || path.resolve(repoRoot, "assets", "mock", "provozy.projection.json"),
  transport: process.env.PROVOZY_TRANSPORT?.trim() || null,
  graph: {
    tenantId: process.env.PROVOZY_TENANT_ID?.trim() || "",
    clientId: process.env.PROVOZY_CLIENT_ID?.trim() || "",
    clientSecret: process.env.PROVOZY_CLIENT_SECRET?.trim() || "",
    siteId: process.env.PROVOZY_SITE_ID?.trim() || "",
    listId: process.env.PROVOZY_LIST_ID?.trim() || "",
  },
};

function hasGraphCredentials() {
  return Boolean(config.graph.tenantId && config.graph.clientId && config.graph.clientSecret && config.graph.siteId && config.graph.listId);
}

function resolveTransport() {
  if (config.transport === "graph") {
    if (!hasGraphCredentials()) {
      throw new Error("PROVOZY_TRANSPORT=graph requires PROVOZY_TENANT_ID, PROVOZY_CLIENT_ID, PROVOZY_CLIENT_SECRET, PROVOZY_SITE_ID and PROVOZY_LIST_ID.");
    }
    return "graph";
  }

  if (config.transport === "local-file") {
    return "local-file";
  }

  return hasGraphCredentials() ? "graph" : "local-file";
}

const transport = resolveTransport();

function jsonResponse(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Provozy-Site-Id, X-Provozy-List-Id",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function textResponse(res, statusCode, message) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Provozy-Site-Id, X-Provozy-List-Id",
    "Cache-Control": "no-store",
  });
  res.end(message);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : null);
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function parseJsonText(raw) {
  return JSON.parse(raw.replace(/^\uFEFF/, ""));
}

class LocalFileBackend {
  constructor(storagePath) {
    this.storagePath = storagePath;
  }

  async readProjection() {
    try {
      const raw = await fs.readFile(this.storagePath, "utf8");
      if (!raw.trim()) {
        return buildProjectionPayload([], {
          sourceWorkbook: config.sourceWorkbook,
          worksheet: config.worksheetName,
          mode: "manual",
          syncedAt: new Date().toISOString(),
        });
      }
      return parseJsonText(raw);
    } catch (error) {
      return buildProjectionPayload([], {
        sourceWorkbook: config.sourceWorkbook,
        worksheet: config.worksheetName,
        mode: "manual",
        syncedAt: new Date().toISOString(),
      });
    }
  }

  async writeProjection(payload) {
    await fs.mkdir(path.dirname(this.storagePath), { recursive: true });
    await fs.writeFile(this.storagePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }
}

class GraphBackend {
  constructor(graphConfig) {
    this.client = new SharePointGraphClient({
      ...graphConfig,
      sourceWorkbook: config.sourceWorkbook,
      worksheet: config.worksheetName,
      mode: "manual",
    });
  }

  async readProjection() {
    return this.client.readProjection();
  }

  async writeProjection(payload) {
    return this.client.writeProjection(payload);
  }
}

const backend = transport === "graph" ? new GraphBackend(config.graph) : new LocalFileBackend(config.storagePath);

async function handleRead() {
  return backend.readProjection();
}

async function handleWrite(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.items)) {
    throw new Error("Invalid projection payload.");
  }

  await backend.writeProjection(payload);
  return { ok: true };
}

async function handleSync() {
  const sourceRows = await readWorkbookRows(config.workbookPath, config.worksheetName);
  const sourceItems = sourceRows.map(projectSourceRowToProjectionItem);
  const existingPayload = await backend.readProjection();
  const result = syncProjection(sourceItems, existingPayload.items ?? [], {
    sourceWorkbook: config.sourceWorkbook,
    worksheet: config.worksheetName,
    mode: "manual",
    syncedAt: new Date().toISOString(),
  });

  await backend.writeProjection(result.payload);
  return result;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const route = url.pathname.replace(/^\/api/, "");

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Provozy-Site-Id, X-Provozy-List-Id",
      });
      res.end();
      return;
    }

    if (req.method === "GET" && route === "/health") {
      jsonResponse(res, 200, {
        ok: true,
        transport,
        graphConfigured: hasGraphCredentials(),
      });
      return;
    }

    if (req.method === "GET" && route === "/provozy") {
      const payload = await handleRead();
      jsonResponse(res, 200, payload);
      return;
    }

    if (req.method === "PUT" && route === "/provozy") {
      const body = await readRequestBody(req);
      const result = await handleWrite(body);
      jsonResponse(res, 200, result);
      return;
    }

    if (req.method === "POST" && route === "/provozy/sync") {
      const result = await handleSync();
      jsonResponse(res, 200, result);
      return;
    }

    textResponse(res, 404, "Not found");
  } catch (error) {
    jsonResponse(res, 500, {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

server.listen(config.port, "127.0.0.1", () => {
  // Keep startup noise small but explicit.
  console.log(
    `[provozy-adapter] listening on http://127.0.0.1:${config.port} (${transport}${transport === "graph" ? ", graph" : ", local-file"} )`,
  );
});
