import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, normalize } from "node:path";
import { createSubmitHandler, createTallyHandler } from "../server/handlers.js";
import { fileStore } from "../server/stores/file.js";
import { memoryStore } from "../server/stores/memory.js";
import type { Store } from "../server/stores/types.js";
import { UsageError, type Loaded } from "./load.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};

export interface DevOptions {
  port: number;
  host: string;
  store: "memory" | "file";
  dataDir?: string;
  /** also serve on this machine's private network addresses, for rating from a phone on the same Wi-Fi */
  lan?: boolean;
}

const PRIVATE_IPV4 = [/^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./];

/**
 * This machine's private IPv4 addresses (RFC 1918: 10/8, 172.16/12, 192.168/16), as a
 * Wi-Fi router hands out. Public addresses are left out, so on a network that gives
 * the machine one, --lan refuses to start rather than serve the page to the internet.
 * So are Tailscale's 100.64/10 and link-local 169.254/16: a phone on the same Wi-Fi
 * doesn't need them.
 */
export function lanAddresses(nets: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const found = new Set<string>();
  for (const list of Object.values(nets))
    for (const n of list ?? []) if (n.family === "IPv4" && !n.internal && PRIVATE_IPV4.some((r) => r.test(n.address))) found.add(n.address);
  return [...found];
}

/**
 * The page origins whose answers the submit handler accepts. A browser sends Origin
 * with every POST, so this list is what stops another website, open in the same
 * browser, from posting answers here. Localhost always; with --lan, also
 * http://<address>:<port> for each private address, which is exactly the origin a
 * phone sees after loading the page from that address.
 *
 * They are IP literals on purpose. "Origin equals Host" would also accept a
 * DNS-rebinding site (evil.example re-pointed at this machine), because its Origin
 * and Host headers match each other; its Origin can never be one of these.
 *
 * The check does not stop a script on the same network: it can send any Origin it
 * likes. Who can reach the port is the real boundary, which is why --lan is off by
 * default and the server warns when it is on.
 */
export function devOrigins(port: number, lan: readonly string[] = []): string[] {
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`, ...lan.map((a) => `http://${a}:${port}`)];
}

/** What `blindpanel dev` prints once it is listening. */
export function devBanner(title: string, s: { url: string; lanUrls: string[] }, store: "memory" | "file", dataDir?: string): string {
  const lan = s.lanUrls.length
    ? `${s.lanUrls.map((u) => `  ${u}  (on this network)\n`).join("")}  Warning: anyone on this network can open the page while the server runs; use it for your own sittings only.\n`
    : "";
  return `blindpanel dev: ${title}\n  ${s.url}\n${lan}  store: ${store}${store === "file" ? ` (${dataDir ?? ".blindpanel/data"})` : " (forgotten on exit)"}\n  Ctrl+C to stop`;
}

async function toRequest(req: IncomingMessage, origin: string): Promise<Request> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 64 * 1024) break; // the handler answers 413 well before this
    chunks.push(c as Buffer);
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks);
  return new Request(new URL(req.url ?? "/", origin), { method: req.method, headers, body });
}

async function send(res: ServerResponse, r: Response) {
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}

export function serveFile(root: string, req: IncomingMessage, res: ServerResponse) {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  const rel = normalize(path === "/" ? "/index.html" : path).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, rel);
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    return;
  }
  const size = statSync(file).size;
  const type = TYPES[extname(file)] ?? "application/octet-stream";
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  const base = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-cache" };
  if (range) {
    const start = range[1] ? Number(range[1]) : size - Number(range[2]);
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}` }).end();
      return;
    }
    res.writeHead(206, { ...base, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...base, "content-length": size });
  if (req.method === "HEAD") res.end();
  else createReadStream(file).pipe(res);
}

function listen(listener: RequestListener, port: number, host: string): Promise<Server> {
  const server = createServer(listener);
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(port, host, () => ok(server));
  });
}

const closeAll = (servers: Server[]) => Promise.all(servers.map((s) => new Promise<void>((ok) => s.close(() => ok()))));

/**
 * Serves a built study with /api/submit and /api/tally over a local store. Not for production.
 * With `lan`, a second listener on each private address (never 0.0.0.0, so a VPN or a
 * public interface stays closed) serves the same page and accepts that page's answers.
 */
export async function serve(
  l: Loaded,
  root: string,
  o: DevOptions,
): Promise<{ server: Server; url: string; lanUrls: string[]; store: Store; close: () => Promise<void> }> {
  const lan = o.lan ? lanAddresses() : [];
  if (o.lan && !lan.length)
    throw new UsageError("--lan: this machine has no private network address (10.x, 172.16-31.x or 192.168.x). Join the Wi-Fi and try again.");
  const store = o.store === "file" ? fileStore({ dir: o.dataDir }) : memoryStore();
  const origins = devOrigins(o.port, lan);
  const submit = createSubmitHandler({ study: l.study, store, allowedOrigins: origins });
  const tally = createTallyHandler({ study: l.study, store });
  const listener: RequestListener = async (req, res) => {
    try {
      const path = new URL(req.url ?? "/", "http://x").pathname;
      if (path === l.study.endpoints.submit) return send(res, await submit(await toRequest(req, origins[0])));
      if (path === l.study.endpoints.tally) return send(res, await tally(await toRequest(req, origins[0])));
      serveFile(root, req, res);
    } catch (e) {
      res.writeHead(500, { "content-type": "text/plain" }).end(String(e));
    }
  };
  const server = await listen(listener, o.port, o.host);
  const servers = [server];
  try {
    for (const a of lan) servers.push(await listen(listener, o.port, a));
  } catch (e) {
    await closeAll(servers);
    throw e;
  }
  return {
    server,
    url: `http://${o.host === "127.0.0.1" ? "localhost" : o.host}:${o.port}/`,
    lanUrls: lan.map((a) => `http://${a}:${o.port}/`),
    store,
    close: () => closeAll(servers).then(() => undefined),
  };
}
