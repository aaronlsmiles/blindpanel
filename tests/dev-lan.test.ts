// `blindpanel dev --lan`: which page origins may post answers, which addresses are served,
// and what the server prints. The live-network tests need a private address on this
// machine and skip without one.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devBanner, devOrigins, lanAddresses, serve } from "../src/cli/dev.js";
import { loadStudy, UsageError } from "../src/cli/load.js";
import { main } from "../src/cli/main.js";
import { buildSite } from "../src/cli/site.js";
import { participantOrder } from "../src/core/order.js";
import { buildSubmission } from "../src/core/payload.js";
import type { Study, Submission } from "../src/core/types.js";
import { createSubmitHandler, memoryStore } from "../src/server/index.js";
import { loadExample } from "./helpers.js";

const EX = join(import.meta.dirname, "../examples/synthetic");
const tmp = mkdtempSync(join(tmpdir(), "bp-lan-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let study: Study;
beforeAll(async () => ({ study } = await loadExample("synthetic")));

let n = 0;
async function submission(s: Study = study): Promise<Submission> {
  const session = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const order = await participantOrder(s, session);
  const b = order.blocks[0];
  return buildSubmission(s, {
    session, order, blocks: 1,
    answers: {
      baseline: Object.fromEntries(b.baseline.map((p) => [p, { drawing: 5 }])),
      clips: Object.fromEntries(b.clips.map((c, i) => [c, { look: 4, same: (i % 5) + 1 }])),
    },
    delivery: { autoplay: true, keyboard: false, seconds: 30 },
  });
}

const PORT = 5173;
const PHONE_SEES = `http://192.168.1.20:${PORT}`; // the page as a phone loads it from the Mac's Wi-Fi address

/** The status the dev server's submit handler gives a post from a page at `origin`. */
async function statusFor(allowed: string[], origin: string | null) {
  const submit = createSubmitHandler({ study, store: memoryStore(), allowedOrigins: allowed });
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (origin !== null) headers.origin = origin;
  return (await submit(new Request(`${PHONE_SEES}/api/submit`, { method: "POST", headers, body: JSON.stringify(await submission()) }))).status;
}

describe("the origin decision", () => {
  test("without --lan: localhost only, so the page's LAN origin is refused", async () => {
    const allowed = devOrigins(PORT);
    expect(allowed).toEqual([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
    expect(await statusFor(allowed, `http://localhost:${PORT}`)).toBe(200);
    expect(await statusFor(allowed, PHONE_SEES)).toBe(403);
  });

  test("with --lan: the page's own LAN origin is accepted, and localhost still is", async () => {
    const allowed = devOrigins(PORT, ["192.168.1.20"]);
    expect(await statusFor(allowed, PHONE_SEES)).toBe(200);
    expect(await statusFor(allowed, `http://localhost:${PORT}`)).toBe(200);
  });

  test.each([
    ["another website", "https://evil.example"],
    ["a DNS-rebinding site on the same port (its Origin names the site, not the address)", `http://evil.example:${PORT}`],
    ["another machine on the network", `http://192.168.1.21:${PORT}`],
    ["another server on this machine", "http://192.168.1.20:3000"],
    ["the same address over https", `https://192.168.1.20:${PORT}`],
    ["the same address without the port", "http://192.168.1.20"],
    ["an opaque origin (a sandboxed frame or a file)", "null"],
    ["no Origin at all", null],
  ])("with --lan, %s is still refused", async (_why, origin) => {
    expect(await statusFor(devOrigins(PORT, ["192.168.1.20"]), origin)).toBe(403);
  });
});

describe("lanAddresses", () => {
  const nic = (address: string, extra: Partial<{ family: "IPv4" | "IPv6"; internal: boolean }> = {}) => ({
    address, netmask: "255.255.255.0", family: "IPv4" as const, mac: "00:00:00:00:00:00", internal: false, cidr: null, ...extra,
  });
  test("keeps private IPv4 addresses only (RFC 1918)", () => {
    const nets = {
      lo0: [nic("127.0.0.1", { internal: true }), nic("::1", { family: "IPv6", internal: true })],
      en0: [nic("fe80::1", { family: "IPv6" }), nic("192.168.1.20")],
      en5: [nic("10.0.0.7"), nic("172.16.0.2"), nic("172.31.255.1")],
      utun4: [nic("100.101.102.103")], // Tailscale's 100.64/10
      bridge0: [nic("169.254.10.10")], // link-local
      en9: [nic("81.2.69.160"), nic("172.15.0.1"), nic("172.32.0.1")], // public, and just outside 172.16/12
    };
    expect(lanAddresses(nets as never)).toEqual(["192.168.1.20", "10.0.0.7", "172.16.0.2", "172.31.255.1"]);
  });
  test("an address on two interfaces is listed once", () => {
    expect(lanAddresses({ en0: [nic("192.168.1.20")], en1: [nic("192.168.1.20")] } as never)).toEqual(["192.168.1.20"]);
  });
});

describe("what dev prints", () => {
  test("without --lan, exactly what it printed before", () => {
    expect(devBanner("A study", { url: "http://localhost:5173/", lanUrls: [] }, "memory")).toBe(
      "blindpanel dev: A study\n  http://localhost:5173/\n  store: memory (forgotten on exit)\n  Ctrl+C to stop",
    );
    expect(devBanner("A study", { url: "http://localhost:5173/", lanUrls: [] }, "file")).toBe(
      "blindpanel dev: A study\n  http://localhost:5173/\n  store: file (.blindpanel/data)\n  Ctrl+C to stop",
    );
  });
  test("with --lan, each LAN URL and a one-line warning", () => {
    const lines = devBanner("A study", { url: "http://localhost:5173/", lanUrls: ["http://192.168.1.20:5173/"] }, "file", "data").split("\n");
    expect(lines).toEqual([
      "blindpanel dev: A study",
      "  http://localhost:5173/",
      "  http://192.168.1.20:5173/  (on this network)",
      "  Warning: anyone on this network can open the page while the server runs; use it for your own sittings only.",
      "  store: file (data)",
      "  Ctrl+C to stop",
    ]);
  });
});

test("--lan with --host is refused: --lan picks its own addresses", async () => {
  await expect(main(["dev", join(EX, "study.yaml"), "--lan", "--host", "0.0.0.0"])).rejects.toThrow(UsageError);
});

const lan = lanAddresses();
describe.skipIf(lan.length === 0)("on this machine's network", () => {
  let l: Awaited<ReturnType<typeof loadStudy>>;
  let out = "";
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmp, "study-"));
    cpSync(EX, dir, { recursive: true });
    l = await loadStudy(join(dir, "study.yaml"));
    out = buildSite(l, join(dir, "site"));
  });
  const postFrom = async (base: string, origin: string) =>
    (await fetch(base + "api/submit", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(await submission(l.study)) })).status;

  test("without --lan, the LAN address is not served at all", async () => {
    const s = await serve(l, out, { port: 5393, host: "127.0.0.1", store: "memory" });
    try {
      expect(s.lanUrls).toEqual([]);
      expect((await fetch(s.url)).status).toBe(200);
      await expect(fetch(`http://${lan[0]}:5393/`)).rejects.toThrow();
    } finally {
      await s.close();
    }
  });

  test("with --lan, a page loaded from the LAN address can send its answers; a foreign page can't", async () => {
    const s = await serve(l, out, { port: 5394, host: "127.0.0.1", store: "memory", lan: true });
    try {
      expect(s.lanUrls).toEqual(lan.map((a) => `http://${a}:5394/`));
      const phone = s.lanUrls[0];
      expect((await fetch(phone)).status).toBe(200);
      expect(await postFrom(phone, phone.replace(/\/$/, ""))).toBe(200);
      expect(await postFrom(phone, "https://evil.example")).toBe(403);
      expect(await postFrom(s.url, "http://localhost:5394")).toBe(200);
    } finally {
      await s.close();
    }
    await expect(fetch(`http://${lan[0]}:5394/`)).rejects.toThrow(); // close() closed the LAN listener too
  });
});
