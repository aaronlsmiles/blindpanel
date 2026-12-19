import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { fileStore } from "../src/server/stores/file.js";
import { memoryStore } from "../src/server/stores/memory.js";
import { supabaseStore } from "../src/server/stores/supabase.js";
import type { Row, Store } from "../src/server/stores/types.js";
import { readFileSync } from "node:fs";

const tmp = mkdtempSync(join(tmpdir(), "bp-marks-store-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
const row = (marks?: Row["marks"]): Row => ({
  study: "demo", instrument: "1", session: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  order: { baseline: [], clips: ["ca", "cb"] },
  answers: { baseline: {}, clips: { ca: { look: 3, same: 4 }, cb: { look: 2, same: 2 } } },
  ...(marks ? { marks } : {}),
  delivery: { autoplay: true, keyboard: false, duration_s: 30, ui: "t" }, flags: [], received_day: "2026-12-19",
});
const TICKED = { clips: { ca: ["standout", "snap-big"] } };

const SCHEMA = readFileSync(join(import.meta.dirname, "../sql/schema.sql"), "utf8");
let db: PGlite;

/** PostgREST in a few lines: just the two requests supabaseStore makes, run against sql/schema.sql in PGlite. */
const postgrest: typeof fetch = (async (url: string, init: RequestInit = {}) => {
  const u = new URL(url);
  if (init.method === "POST" && u.pathname === "/rest/v1/submissions") {
    // PostgREST rejects a column the table does not have; so does this
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const cols = Object.keys(body);
    const have = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_schema = 'blindpanel' and table_name = 'submissions'")).rows.map((r) => r.column_name);
    const missing = cols.find((c) => !have.includes(c));
    if (missing) return new Response(JSON.stringify({ code: "PGRST204", message: `Could not find the '${missing}' column` }), { status: 400 });
    await db.query(
      `insert into blindpanel.submissions (${cols.join(", ")}) select ${cols.join(", ")} from jsonb_populate_record(null::blindpanel.submissions, $1::jsonb)`,
      [JSON.stringify(body)],
    );
    return new Response(null, { status: 201 });
  }
  if (u.pathname === "/rest/v1/submissions") {
    const study = u.searchParams.get("study")!.replace(/^eq\./, "");
    const select = u.searchParams.get("select")!;
    try {
      const r = await db.query(`select ${select} from blindpanel.submissions where study = $1 order by id`, [study]);
      return Response.json(r.rows);
    } catch (e) {
      return new Response(JSON.stringify({ message: String(e) }), { status: 400 });
    }
  }
  return new Response("{}", { status: 404 });
}) as typeof fetch;

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;");
  await db.exec(SCHEMA);
});
afterAll(() => db.close());

const stores: [string, () => Store][] = [
  ["memoryStore", () => memoryStore()],
  ["fileStore", () => fileStore({ dir: mkdtempSync(join(tmp, "f-")) })],
  ["supabaseStore on sql/schema.sql", () => {
    // each store gets its own study so rows from the other cases do not mix in
    return supabaseStore({ url: "https://x.supabase.co", key: "k", fetch: postgrest });
  }],
];

describe.each(stores)("marks round-trip: %s", (_name, make) => {
  test("a row with marks comes back with them, and a row without comes back without the key", async () => {
    const store = make();
    const a = row(TICKED);
    const b = row();
    // distinct studies keep the shared database apart across cases
    a.study = b.study = `s${++n}`;
    expect(await store.insert(a)).toBe("ok");
    expect(await store.insert(b)).toBe("ok");
    const rows = await store.rows(a.study);
    expect(rows).toHaveLength(2);
    expect(rows[0].marks).toEqual(TICKED);
    expect(rows[1]).not.toHaveProperty("marks");
    expect(rows[1].answers).toEqual(b.answers);
  });
});

describe("supabaseStore", () => {
  test("a row without marks posts no marks key, so a 0.6.0 schema still accepts it", async () => {
    const bodies: Record<string, unknown>[] = [];
    const f = (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response(null, { status: 201 }))) as unknown as typeof fetch;
    const store = supabaseStore({ url: "https://x", key: "k", fetch: f });
    await store.insert(row());
    await store.insert(row(TICKED));
    expect(bodies[0]).not.toHaveProperty("marks");
    expect(bodies[1].marks).toEqual(TICKED);
  });

  test("rows asks for the marks column and reads its empty default as no marks", async () => {
    const calls: string[] = [];
    const f = (async (u: string) => {
      calls.push(u);
      const { order, ...r } = row();
      return Response.json([{ ...r, item_order: order, marks: {} }, { ...r, item_order: order, marks: null }, { ...r, item_order: order, marks: TICKED }]);
    }) as unknown as typeof fetch;
    const rows = await supabaseStore({ url: "https://x", key: "k", fetch: f }).rows("demo");
    expect(decodeURIComponent(calls[0])).toMatch(/select=[^&]*,marks,/);
    expect(rows.map((r) => "marks" in r)).toEqual([false, false, true]);
    expect(rows[2].marks).toEqual(TICKED);
  });
});

describe("sql/schema.sql: marks", () => {
  const insert = `insert into blindpanel.submissions (study, instrument, session, item_order, answers, delivery, marks)
    values ('demo', '1', $1, '{}', '{}', '{}', $2)`;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const state = async (p: Promise<unknown>) => {
    try {
      await p;
      return "ok";
    } catch (e) {
      return (e as { code?: string }).code ?? String(e);
    }
  };

  test("the column defaults to an empty object, and an insert without it is accepted", async () => {
    const s = uuid();
    await db.query("insert into blindpanel.submissions (study, instrument, session, item_order, answers, delivery) values ('demo', '1', $1, '{}', '{}', '{}')", [s]);
    const r = await db.query<{ marks: unknown }>("select marks from blindpanel.submissions where session = $1", [s]);
    expect(r.rows[0].marks).toEqual({});
  });

  test("marks are stored, must be an object and are capped in size", async () => {
    const s = uuid();
    await db.query(insert, [s, TICKED]);
    expect((await db.query<{ marks: unknown }>("select marks from blindpanel.submissions where session = $1", [s])).rows[0].marks).toEqual(TICKED);
    expect(await state(db.query(insert, [uuid(), JSON.stringify(["x"])]))).toBe("23514");
    expect(await state(db.query(insert, [uuid(), { clips: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`c${i}xxxxxxxx`, ["standout", "poor"]])) }]))).toBe("23514");
  });

  test("service_role can read the column, and the tally ignores it", async () => {
    await db.exec("set role service_role");
    try {
      const r = await db.query("select marks from blindpanel.submissions limit 1");
      expect(r.rows).toHaveLength(1);
      const t = await db.query<{ t: { items: unknown } }>("select blindpanel.tally('demo', 1) as t");
      expect(JSON.stringify(t.rows[0].t)).not.toMatch(/standout/);
    } finally {
      await db.exec("reset role");
    }
  });

  test("applying the schema over a 0.6.0 database adds the column and keeps its rows", async () => {
    const old = execFileSync("git", ["show", "7de3cc9:sql/schema.sql"], { cwd: join(import.meta.dirname, ".."), encoding: "utf8" });
    const legacy = new PGlite();
    try {
      await legacy.exec("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;");
      await legacy.exec(old);
      await legacy.query("insert into blindpanel.submissions (study, instrument, session, item_order, answers, delivery) values ('demo', '1', $1, '{}', '{}', '{}')", [uuid()]);
      await legacy.exec(SCHEMA);
      const r = await legacy.query<{ marks: unknown }>("select marks from blindpanel.submissions");
      expect(r.rows).toEqual([{ marks: {} }]);
      await legacy.exec(SCHEMA);
    } finally {
      await legacy.close();
    }
  });
});
