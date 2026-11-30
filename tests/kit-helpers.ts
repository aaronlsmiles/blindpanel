import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { compile } from "../src/core/compile.js";
import { StudyConfig } from "../src/core/schema.js";

const DIR = join(import.meta.dirname, "fixtures/mini");
const read = (p: string) => readFileSync(join(DIR, p), "utf8");
export const io = { readText: read, listDir: (p: string) => (p === "reference/" ? ["ratings-R1.json", "ratings-R2.json"] : []) };

export const SESSIONS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
];

/** The mini study without its baseline part, with `groups.length` clips (clip-0 …), each in the group named at its index. */
export function kitConfig(groups: (string | undefined)[], edit: (c: any) => void = () => {}) {
  const c = parse(read("study.yaml"));
  delete c.parts.baseline;
  c.questions = c.questions.filter((q: any) => q.part === "clips");
  Object.assign(c.parts.clips, { extend: true, session_size: 3 });
  c.items.clips = groups.map((g, i) => ({ id: `clip-${i}`, reference: "panel-a", file: `clip-${i}.mp4`, label: `M${i}`, ...(g === undefined ? {} : { group: g }) }));
  edit(c);
  return c;
}

export const issues = (c: unknown) => {
  const r = StudyConfig.safeParse(c);
  return r.success ? [] : r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
};

export async function kitStudy(groups: (string | undefined)[], edit: (c: any) => void = () => {}) {
  return compile(StudyConfig.parse(kitConfig(groups, edit)), io);
}

export const PRACTICE_SHA = "ab".repeat(32);
/** one or two practice items beside the panel the scored clips use */
export const withPractice = (c: any, items: any[] = [{ id: "warm-up", reference: "panel-a", file: "warm-up.mp4", sha256: PRACTICE_SHA }]) => {
  c.items.practice = structuredClone(items);
  c.parts.practice = { intro: ["A **practice** round first."] };
};
