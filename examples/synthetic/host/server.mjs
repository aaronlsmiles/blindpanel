// A minimal host backend: node server.mjs <built-study-dir> [port]
// Serves the host page, the kit's browser modules, the built study's files, and the kit's two API
// handlers over an in-memory store. A real host does the same with its own framework and a real store.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createSubmitHandler, createTallyHandler, memoryStore } from "blindpanel/server";

const site = resolve(process.argv[2] ?? ".blindpanel/build/synthetic");
const port = Number(process.argv[3] ?? 5315);
const here = dirname(fileURLToPath(import.meta.url));
// dist/ of the installed kit: the page imports its modules from /kit/ui/
const kit = dirname(dirname(fileURLToPath(import.meta.resolve("blindpanel/ui/style.css"))));

const study = JSON.parse(readFileSync(join(site, "study.json"), "utf8"));
const store = memoryStore();
// The submit handler refuses any POST whose Origin is not listed: the page's own origin, nothing else.
const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
const submit = createSubmitHandler({ study, store, allowedOrigins: origins });
const tally = createTallyHandler({ study, store });

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".mp4": "video/mp4",
  ".png": "image/png",
};

async function toRequest(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks);
  return new Request(new URL(req.url, origins[0]), { method: req.method, headers: req.headers, body });
}

function sendFile(res, root, rel) {
  const file = resolve(root, "." + rel);
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) return false;
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
  createReadStream(file).pipe(res);
  return true;
}

createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, origins[0]).pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  const api = path === study.endpoints.submit ? submit : path === study.endpoints.tally ? tally : null;
  let found;
  if (api) {
    const r = await api(await toRequest(req));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  if (path === "/") found = sendFile(res, here, "/index.html");
  else if (path.startsWith("/kit/")) found = sendFile(res, kit, path.slice(4));
  else found = sendFile(res, site, path);
  if (!found) res.writeHead(404, { "content-type": "text/plain" }).end("not found");
}).listen(port, "127.0.0.1", () => console.log(`host page: http://localhost:${port}/  (study from ${site})`));
