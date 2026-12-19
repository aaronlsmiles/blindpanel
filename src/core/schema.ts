import { z } from "zod";
import { MIN_REPEAT_CHANCE, repeatPlacementChance } from "./order.js";
import { hasMarkup, plainText } from "./text.js";

const Wording = z
  .string()
  .min(1)
  .max(4000)
  .refine((s) => !hasMarkup(s), "wording supports **bold** only, not HTML");
const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, "letters, digits, '.', '_' or '-'");
const Hex64 = z.string().regex(/^[0-9a-f]{64}$/, "64 lower-case hex characters");

const Display = z.strictObject({
  /** the copy's width in pixels (the srcset's w descriptor) */
  width: z.int().min(1).max(16384),
  /** path under media.base; defaults to <code>-w<width>.webp for remote media */
  file: z.string().max(256).optional(),
  sha256: Hex64.optional(),
});

const Panel = z.strictObject({
  id: Id,
  /** the key this panel has in the reference ratings files */
  ref: z.string().max(64).optional(),
  /** path under media.base; defaults to <code>.png for remote media */
  file: z.string().max(256).optional(),
  sha256: Hex64.optional(),
  /** smaller copies for the page to show (srcset); the file above stays the fallback */
  display: z.array(Display).min(1).optional(),
});

const Clip = z.strictObject({
  id: Id,
  ref: z.string().max(64).optional(),
  /** the id of the panel shown beside this clip */
  reference: Id,
  file: z.string().max(256).optional(),
  sha256: Hex64.optional(),
  /** shown only after the visitor finishes */
  label: z.string().min(1).max(120),
  meta: z.record(z.string(), z.union([z.string(), z.number()])).prefault({}),
  link: z.url().optional(),
  /** with parts.clips.grouped, the clips of one group are shown back to back. Served in study.json: name no model */
  group: Id.optional(),
});

/** a warm-up clip: shown before the scored clips, answered in memory only, never ordered or submitted */
const PracticeItem = z.strictObject({
  id: Id,
  /** the id of the panel shown beside this clip */
  reference: Id,
  file: z.string().max(256).optional(),
  /** required: the lock covers it, so the fixed practice material is checkable */
  sha256: Hex64,
  /** picks the caption, when the study has captions. Served in study.json: name no model */
  group: Id.optional(),
});

const Question = z.strictObject({
  id: Id,
  /** a short name for results headings (not part of the instrument wording) */
  short: z.string().min(1).max(60).optional(),
  part: z.enum(["baseline", "clips"]),
  text: Wording,
  direction: Wording.optional(),
  notes: z.array(Wording).prefault([]),
  intro_notes: z.array(Wording).prefault([]),
  scale: Id,
});

const Mark = z.strictObject({
  id: Id,
  label: z
    .string()
    .min(1)
    .max(200)
    .refine((s) => !hasMarkup(s), "wording supports **bold** only, not HTML"),
});

const Scale = z.strictObject({
  /**
   * ordinal (the default): exactly 5 labelled points, 1 = low … 5 = high, with ordinal statistics.
   * choice: 2–12 nominal options, answered 1…n in the order listed; the numbers carry no order.
   */
  kind: z.enum(["ordinal", "choice"]).prefault("ordinal"),
  // 12 is also the cap in sql/schema.sql: tally() counts only options 1–12. Raise both together.
  labels: z.array(Wording).min(2).max(12),
});

export const StudyConfig = z
  .strictObject({
    $schema: z.string().optional(),
    blindpanel: z.literal(1),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "lower-case letters, digits and '-'"),
    title: z.string().min(1).max(120),
    /** the instrument version; bump it whenever any wording changes */
    instrument: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
    privacy: Wording.prefault(
      "No names, accounts, cookies, IP addresses or browser details are stored. Opting in sends a random session id, your answers, their order and a rounded duration.",
    ),
    media: z.strictObject({
      /** an https URL, or a folder next to study.yaml (copied into the build) */
      base: z.string().min(1),
      /** origins the page may load media from, besides its own */
      origins: z.array(z.url()).prefault([]),
    }),
    blinding: z.strictObject({
      seed: z.string().min(4).max(64),
      /** one term per line (or /regex/); build-time only, never shipped */
      banned_terms_file: z.string().optional(),
      /** byte-exact media may carry provenance (C2PA); the docs say so */
      embedded_provenance: z.literal("allow").prefault("allow"),
    }),
    scales: z.record(Id, Scale),
    questions: z.array(Question).min(1),
    parts: z.strictObject({
      baseline: z.strictObject({ intro: z.array(Wording).prefault([]) }).optional(),
      practice: z.strictObject({ intro: z.array(Wording).prefault([]) }).optional(),
      clips: z.strictObject({
        intro: z.array(Wording).prefault([]),
        watch_note: Wording,
        clip_seconds: z.number().positive().max(600),
        session_size: z.int().min(1),
        extend: z.boolean().prefault(false),
        /** with extend: serve the rest of the order in blocks of this many clips, each ending in its own end screen */
        extend_size: z.int().min(1).optional(),
        video: z
          .strictObject({
            loop: z.boolean().prefault(true),
            autoplay: z.enum(["unless_reduced_motion", "never"]).prefault("unless_reduced_motion"),
          })
          .prefault({}),
        /** show each group's clips back to back, groups and clips in a seeded order (0.4) */
        grouped: z.boolean().optional(),
        /** the first block holds one seeded clip from each group (docs/order.md, "Stratified first block") */
        first_block: z.strictObject({ stratify_by: z.literal("group") }).optional(),
        /** one line per group, shown on each of the group's clip screens; hashed with the wording */
        captions: z.record(Id, Wording).optional(),
        /** unscored ticks shown under each clip's questions: a note for the rater, never a score (0.7) */
        marks: z.array(Mark).min(1).max(6).optional(),
        /** the heading over the marks (default "Marks, not scored") */
        marks_heading: z.string().min(1).max(120).optional(),
        /** attention repeats: clips shown a second time at fixed positions (0.3) */
        repeats: z
          .strictObject({
            /** a repeat sits at least this many places after its original */
            min_gap: z.int().min(1).prefault(5),
            items: z.array(z.strictObject({ of: z.string(), position: z.int().min(2) })).min(1).max(10),
          })
          .optional(),
      }),
    }),
    items: z.strictObject({
      panels: z.array(Panel).min(1),
      clips: z.array(Clip).min(1),
      practice: z.array(PracticeItem).min(1).optional(),
    }),
    reference: z
      .strictObject({
        /** a folder of ratings-<RATER>.json files (the StillDrawn shape) */
        ratings: z.string(),
        author_slot: z.string().optional(),
        metrics: z.string().optional(),
        attribution: z.string().max(400).optional(),
      })
      .optional(),
    modes: z
      .strictObject({
        public: z
          .strictObject({
            submit: z.boolean().prefault(true),
            tally: z.boolean().prefault(true),
            min_crowd_n: z.int().min(1).prefault(5),
          })
          .prefault({}),
      })
      .prefault({}),
    endpoints: z
      .strictObject({
        submit: z.string().prefault("/api/submit"),
        tally: z.string().prefault("/api/tally"),
        reveal: z.string().prefault("reveal.json"),
      })
      .prefault({}),
  })
  .superRefine((c, ctx) => {
    const err = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    c.questions.forEach((q, i) => {
      if (!(q.scale in c.scales)) err(["questions", i, "scale"], `no scale named ${q.scale}`);
      if (q.direction && c.scales[q.scale]?.kind === "choice")
        err(["questions", i, "direction"], "a choice question has no direction: its options are not ordered");
      if (q.part === "baseline" && !c.parts.baseline) err(["questions", i, "part"], "baseline question but no baseline part");
    });
    if (c.parts.baseline && !c.questions.some((q) => q.part === "baseline"))
      err(["parts", "baseline"], "baseline part without a baseline question");
    if (!c.questions.some((q) => q.part === "clips")) err(["questions"], "no clip question");
    const dup = (xs: string[]) => xs.find((x, i) => xs.indexOf(x) !== i);
    for (const [id, s] of Object.entries(c.scales)) {
      if (s.kind === "ordinal" && s.labels.length !== 5)
        err(["scales", id, "labels"], `an ordinal scale has exactly 5 labels (${s.labels.length} given); use kind: choice for 2–12 options`);
      if (s.kind === "choice") {
        const twin = dup(s.labels.map((l) => plainText(l).trim().toLowerCase()));
        if (twin) err(["scales", id, "labels"], `two options are both "${twin}"`);
      }
    }
    const qd = dup(c.questions.map((q) => q.id));
    if (qd) err(["questions"], `duplicate question id ${qd}`);
    const marks = c.parts.clips.marks;
    if (c.parts.clips.marks_heading !== undefined && !marks) err(["parts", "clips", "marks_heading"], "marks_heading needs parts.clips.marks");
    if (marks) {
      const md = dup(marks.map((m) => m.id));
      if (md) err(["parts", "clips", "marks"], `duplicate mark id ${md}`);
      // a mark rides in the submission beside the answers: its id must never be read as a question
      marks.forEach((m, i) => {
        if (c.questions.some((q) => q.id === m.id)) err(["parts", "clips", "marks", i, "id"], `mark id ${m.id} is also a question id`);
      });
    }
    const panels = c.items.panels.map((p) => p.id);
    const pd = dup(panels);
    if (pd) err(["items", "panels"], `duplicate panel id ${pd}`);
    c.items.panels.forEach((p, i) => {
      const dw = dup((p.display ?? []).map((d) => String(d.width)));
      if (dw) err(["items", "panels", i, "display"], `two display copies ${dw} px wide`);
    });
    const cd = dup(c.items.clips.map((x) => x.id));
    if (cd) err(["items", "clips"], `duplicate clip id ${cd}`);
    c.items.clips.forEach((x, i) => {
      if (!panels.includes(x.reference)) err(["items", "clips", i, "reference"], `no panel named ${x.reference}`);
    });
    if (c.parts.clips.extend_size !== undefined && !c.parts.clips.extend)
      err(["parts", "clips", "extend_size"], "extend_size needs extend: true");
    const rep = c.parts.clips.repeats;
    const grouped = c.parts.clips.grouped === true;
    const first = c.parts.clips.first_block;
    // a group is served in study.json only when the browser needs it
    const captions = c.parts.clips.captions;
    const groupUsed = grouped || !!first || !!captions;
    const practice = c.items.practice ?? [];
    if (practice.length && !c.parts.practice) err(["items", "practice"], "practice items need parts.practice");
    if (!practice.length && c.parts.practice) err(["parts", "practice"], "parts.practice needs items.practice");
    const practiceDup = dup(practice.map((x) => x.id));
    if (practiceDup) err(["items", "practice"], `duplicate practice id ${practiceDup}`);
    practice.forEach((x, i) => {
      if (panels.includes(x.id) || c.items.clips.some((k) => k.id === x.id))
        err(["items", "practice", i, "id"], `practice id ${x.id} is also a clip or panel id`);
      if (!panels.includes(x.reference)) err(["items", "practice", i, "reference"], `no panel named ${x.reference}`);
      if (x.group !== undefined && !captions) err(["items", "practice", i, "group"], "a group has no effect unless parts.clips.captions uses it");
    });
    c.items.clips.forEach((x, i) => {
      if (grouped && x.group === undefined) err(["items", "clips", i, "group"], "a grouped study needs a group on every clip");
      else if (first && x.group === undefined) err(["items", "clips", i, "group"], "first_block needs a group on every clip");
      if (!groupUsed && x.group !== undefined)
        err(["items", "clips", i, "group"], "a group has no effect unless parts.clips.grouped is true");
    });
    if (captions) {
      const used = new Set([...c.items.clips, ...practice].map((x) => x.group).filter((g) => g !== undefined));
      for (const g of used) if (!(g in captions)) err(["parts", "clips", "captions"], `group ${g} has no caption`);
      for (const g of Object.keys(captions)) if (!used.has(g)) err(["parts", "clips", "captions", g], `no clip is in group ${g}`);
    }
    if (first) {
      if (grouped) err(["parts", "clips", "first_block"], "first_block and grouped cannot be used together");
      if (c.parts.clips.repeats) err(["parts", "clips", "first_block"], "first_block takes no repeats");
      const labels = new Set(c.items.clips.map((x) => x.group).filter((g) => g !== undefined));
      if (c.parts.clips.session_size !== labels.size)
        err(["parts", "clips", "session_size"], `with first_block, session_size must be the number of groups (${labels.size})`);
    }
    // one placement rule at a time: a repeat's position and a group's run could not both be honoured
    if (grouped && rep) err(["parts", "clips", "repeats"], "a grouped study takes no repeats");
    if (!rep && c.parts.clips.session_size > c.items.clips.length)
      err(["parts", "clips", "session_size"], "session_size is larger than the number of clips");
    if (rep) {
      const total = c.items.clips.length + rep.items.length;
      const clipIds = c.items.clips.map((x) => x.id);
      if (c.parts.clips.extend) err(["parts", "clips", "extend"], "a study with repeats is one block: extend must be false");
      if (c.parts.clips.session_size !== total)
        err(["parts", "clips", "session_size"], `with repeats, session_size is the clips plus the repeats (${total})`);
      // a layout error stops the placement check below: its chance would only repeat the error
      let laidOut = true;
      const bad = (path: (string | number)[], message: string) => {
        laidOut = false;
        err(path, message);
      };
      rep.items.forEach((r, i) => {
        if (!clipIds.includes(r.of)) bad(["parts", "clips", "repeats", "items", i, "of"], `no clip named ${r.of}`);
        if (r.position <= rep.min_gap || r.position > total)
          bad(["parts", "clips", "repeats", "items", i, "position"], `position must be from ${rep.min_gap + 1} to ${total}`);
      });
      const twice = dup(rep.items.map((r) => r.of));
      if (twice) bad(["parts", "clips", "repeats", "items"], `clip ${twice} is repeated more than once`);
      const same = dup(rep.items.map((r) => String(r.position)));
      if (same) bad(["parts", "clips", "repeats", "items"], `two repeats at position ${same}`);
      // docs/order.md, "Repeats": the order is searched by redrawing, so refuse a layout it cannot (or may not) find
      if (laidOut) {
        const chance = repeatPlacementChance(c.items.clips.length, rep.items.map((r) => r.position), rep.min_gap);
        if (chance === 0) err(["parts", "clips", "repeats", "items"], "repeats cannot be placed");
        else if (chance < MIN_REPEAT_CHANCE)
          err(["parts", "clips", "repeats", "items"], "repeats are too unlikely to place: the 10,000-draw order search could fail");
      }
    }
    if (!isRemote(c.media.base)) {
      c.items.panels.forEach((p, i) => p.file || err(["items", "panels", i, "file"], "local media need a file"));
      c.items.panels.forEach((p, i) =>
        p.display?.forEach((d, k) => d.file || err(["items", "panels", i, "display", k, "file"], "local media need a file")),
      );
      c.items.clips.forEach((p, i) => p.file || err(["items", "clips", i, "file"], "local media need a file"));
      practice.forEach((p, i) => p.file || err(["items", "practice", i, "file"], "local media need a file"));
    }
  });

export type StudyConfig = z.output<typeof StudyConfig>;

export const isRemote = (base: string) => /^https:\/\//.test(base);

export const studyJsonSchema = () => z.toJSONSchema(StudyConfig, { io: "input", unrepresentable: "any" });
