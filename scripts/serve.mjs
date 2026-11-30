// Serves a folder over HTTP with range requests (browsers need them to seek in a video): node scripts/serve.mjs <dir> <port>.
// For the viewers' end-to-end tests and for looking at examples/viewers by hand; not for production.
import { createServer } from "node:http";
import { resolve } from "node:path";
import { serveFile } from "../dist/cli/dev.js";

const root = resolve(process.argv[2] ?? ".");
const port = Number(process.argv[3] ?? 5314);
createServer((req, res) => serveFile(root, req, res)).listen(port, "127.0.0.1", () => console.log(`serving ${root} at http://127.0.0.1:${port}/`));
