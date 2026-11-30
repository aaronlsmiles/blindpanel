import { checkIndex, checkTake } from "./check.js";
import type { Take, TakesIndex } from "./take.js";

const requests = new Map<string, Promise<unknown>>();

const absolute = (url: string, base?: string) => new URL(url, base ?? (typeof document !== "undefined" ? document.baseURI : undefined)).href;

/** One request per URL per page; a failed request is forgotten so a later call can retry. */
export function fetchJson(url: string): Promise<unknown> {
  const key = absolute(url);
  let p = requests.get(key);
  if (!p) {
    p = fetch(key).then((r) => {
      if (!r.ok) throw new Error(`${key}: ${r.status}`);
      return r.json();
    });
    requests.set(key, p);
    p.catch(() => requests.delete(key));
  }
  return p;
}

export function clearCache() {
  requests.clear();
}

/** A take's media URLs may be relative to the take file; they come back absolute. */
export async function loadTake(url: string): Promise<Take> {
  const base = absolute(url);
  const t = { ...checkTake(await fetchJson(base)) };
  const abs = (u: string) => absolute(u, base);
  t.clip_url = abs(t.clip_url);
  if (t.poster_url) t.poster_url = abs(t.poster_url);
  if (t.original_url) t.original_url = abs(t.original_url);
  if (t.drawing_url) t.drawing_url = Array.isArray(t.drawing_url) ? t.drawing_url.map(abs) : abs(t.drawing_url);
  return t;
}

/** The optional `takes.json` index: `{ ids: [...] }`, any further keys kept. */
export async function loadTakesIndex(url: string): Promise<TakesIndex> {
  return checkIndex(await fetchJson(url));
}
