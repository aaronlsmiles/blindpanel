import { sha256 } from "./rng.js";

/** 16 bytes as a version-4 UUID: version and variant bits set, the rest kept. */
function uuid4(bytes: Uint8Array): string {
  const b = bytes.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * A session id derived from a key, for a host that gives each invited participant a fixed order
 * (docs/hosted.md): the first 16 bytes of SHA-256(key) written as a version-4 UUID, so it passes the
 * payload's session check and the order scheme treats it like any other session.
 */
export async function derivedSession(key: string): Promise<string> {
  return uuid4(await sha256(key));
}

/**
 * A random version-4 UUID. crypto.randomUUID exists only in secure contexts, so a page on a
 * plain-http LAN address (blindpanel dev --lan, on a phone) builds one from getRandomValues,
 * which every context has.
 */
export function randomUuid(): string {
  const c = globalThis.crypto;
  return typeof c.randomUUID === "function" ? c.randomUUID() : uuid4(c.getRandomValues(new Uint8Array(16)));
}
