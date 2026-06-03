import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const distDir = path.resolve(repoRoot, "dist");
const port = Number(process.env.STATIC_DIST_PORT ?? 4174);

const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".ico", "image/x-icon"],
  [".map", "application/json; charset=utf-8"],
]);

function responseHeaders(contentType) {
  return {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  };
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = mimeTypes.get(ext) ?? "application/octet-stream";
  const data = await fs.readFile(filePath);
  res.writeHead(200, responseHeaders(contentType));
  res.end(data);
}

async function handleRequest(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  let filePath = path.join(distDir, url.pathname === "/" ? "index.html" : url.pathname);

  if (!(await fileExists(filePath)) && !path.extname(filePath)) {
    filePath = path.join(distDir, "index.html");
  }

  if (!(await fileExists(filePath))) {
    res.writeHead(404, responseHeaders("application/json; charset=utf-8"));
    res.end(JSON.stringify({ ok: false, error: "Not found" }));
    return;
  }

  await sendFile(res, filePath);
}

const server = http.createServer((req, res) => {
  void handleRequest(req, res).catch((error) => {
    res.writeHead(500, responseHeaders("application/json; charset=utf-8"));
    res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : "Unknown error" }));
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[static-dist] listening on http://127.0.0.1:${port}`);
});

