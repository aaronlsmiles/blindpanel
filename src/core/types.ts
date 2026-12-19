/** The compiled study: everything the page may know before the visitor finishes. */
export interface Study {
  blindpanel: 1;
  id: string;
  instrument: string;
  text_sha256: string;
  seed: string;
  title: string;
  scales: Record<string, Scale>;
  questions: Question[];
  /** reference stills: shown beside clips, and rated in the baseline part when there is one */
  panels: { code: string; image: string; display?: DisplayCopy[] }[];
  parts: { baseline: BaselinePart | null; clips: ClipsPart; practice?: PracticePart };
  modes: { public: { submit: boolean; tally: boolean; min_crowd_n: number } };
  endpoints: { submit: string; tally: string; reveal: string };
  privacy: string;
  /** set only when the reference panel is one rater: the page words its copy for "the reference rater" */
  single_reference?: true;
}

/** a smaller copy of a still, narrowest first; the page offers them as a srcset */
export interface DisplayCopy {
  url: string;
  width: number;
}

export interface Scale {
  /** ordinal: five ordered points. choice: 2–12 nominal options (no order, no endpoints). */
  kind: "ordinal" | "choice";
  min: 1;
  /** 5 for an ordinal scale; the number of options for a choice scale. Answers are integers min…max. */
  max: number;
  labels: string[];
}

export type PartName = "baseline" | "clips";

export interface Question {
  id: string;
  short?: string;
  part: PartName;
  text: string;
  direction?: string;
  /** shown with the question on every screen */
  notes: string[];
  /** shown only in the part's introduction */
  intro_notes: string[];
  scale: string;
}

export interface BaselinePart {
  intro: string[];
}

/** warm-up clips (docs/order.md excluded: never ordered, never submitted); served in study.json, so they name no model */
export interface PracticePart {
  intro: string[];
  items: { code: string; video: string; reference: string; group?: string }[];
}

export interface ClipsPart {
  intro: string[];
  watch_note: string;
  clip_seconds: number;
  session_size: number;
  extend: boolean;
  /** blocks after the first hold this many clips (the last may hold fewer); absent: the rest is one block */
  extend_size?: number;
  video: { loop: boolean; muted: true; autoplay: "unless_reduced_motion" | "never" };
  /** `group` only in a grouped or first_block study; it is served, so it must name nothing the reveal hides */
  items: { code: string; video: string; reference: string; group?: string }[];
  /** attention repeats (0.3): each alias is also an item, showing its original's clip beside its original's still */
  repeats?: Repeats;
  /** a line per group, shown on each clip screen of that group; served, so it names no model */
  captions?: Record<string, string>;
  /** stratified first block: the first block takes one clip from each group (docs/order.md) */
  first_block?: { stratify_by: "group" };
  /** grouped order (0.4): each group's clips back to back (docs/order.md, "Groups"); absent when off */
  grouped?: true;
  /** optional, unscored ticks under a clip's questions (0.7); never in a score, a flag or the tally */
  marks?: Mark[];
  /** the heading over the marks; compile fills the default whenever there are marks */
  marks_heading?: string;
}

export interface Mark {
  id: string;
  label: string;
}

export interface Repeats {
  /** a repeat sits at least this many places after its original */
  min_gap: number;
  /** 1-based positions in the participant's sequence of session_size items */
  items: { alias: string; of: string; position: number }[];
}

/** Fetched only after the visitor finishes: the declared blinding exemption. */
export interface Reveal {
  study: string;
  items: Record<string, { label: string; meta: Record<string, string | number>; link?: string }>;
  reference: Reference | null;
}

export interface Reference {
  raters: string[];
  author_slot?: string;
  /** question id -> raters x items (study order: clip codes, or baseline codes for baseline questions) */
  ratings: Record<string, (number | null)[][]>;
  metrics: Metric[];
  published_alpha?: Record<string, number>;
  /** study-specific caveats shown with the results */
  caveats?: string[];
  attribution?: string;
}

export interface Metric {
  id: string;
  label: string;
  /** one value per clip code, in study order; null where undefined */
  values: (number | null)[];
  /** the direction a worse clip moves the metric: "higher" means a bigger value is worse */
  worse: "higher" | "lower";
  published?: Record<string, { rho: number; ci95?: [number, number]; n: number }>;
}

export interface Submission {
  format: "blindpanel/1";
  study: string;
  instrument: string;
  session: string;
  order: { baseline: string[]; clips: string[] };
  answers: {
    baseline: Record<string, Record<string, number>>;
    clips: Record<string, Record<string, number>>;
  };
  /** only the marks ticked, by clip code; absent when none were (and always absent from a study without marks) */
  marks?: { clips: Record<string, string[]> };
  delivery: { autoplay: boolean; keyboard: boolean; duration_s: number; ui: string };
}
