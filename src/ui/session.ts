import { participantOrder, type ParticipantOrder } from "../core/order.js";
import { DEFAULT_MARKS_HEADING } from "../core/marks.js";
import { buildSubmission } from "../core/payload.js";
import { randomUuid } from "../core/session-id.js";
import { isChoice, keyValue, scaleMax, valueKey } from "../core/scale.js";
import { plainText } from "../core/text.js";
import type { Question, Study, Submission } from "../core/types.js";
import { h, put, rich } from "./dom.js";
import { clear, load, safeStorage, save } from "./storage.js";

export interface SessionOptions {
  /**
   * a random UUID; made here when absent (and kept with the saved progress). When given, only progress
   * saved for this same session is resumed: another participant in the same browser starts fresh.
   */
  session?: string;
  /** where progress is kept; null turns saving off. Defaults to localStorage. */
  storage?: Storage | null;
  /** keyboard shortcuts on at the start (default true) */
  keyboard?: boolean;
  /** defaults to the prefers-reduced-motion media query */
  reducedMotion?: boolean;
  now?: () => number;
  /**
   * For a host that sends the answers itself and shows no results (docs/hosted.md): the end screen's
   * sentence and its button's label. The offer to rate the remaining clips is not shown (the host
   * decides what comes next). The button still emits `complete`.
   */
  end?: { text: string; button: string };
  /**
   * For a host that reveals nothing (docs/hosted.md): the sentence after the intro's count of stills
   * and clips, in place of "Model names stay hidden until you finish."; false shows the count alone.
   */
  intro?: string | false;
}

export interface CompleteEvent {
  submission: Submission;
  /** blocks finished: 1 for the session, 2 after extending */
  blocks: number;
}

type Events = { complete: CompleteEvent; step: { index: number; kind: Step["kind"] } };
type Listener<K extends keyof Events> = (e: Events[K]) => void;

type Step =
  | { kind: "intro" }
  | { kind: "panel"; code: string; n: number; of: number }
  | { kind: "practice"; code: string; n: number; of: number }
  | { kind: "clip"; code: string; n: number; of: number }
  | { kind: "end"; block: number };

interface Saved {
  session: string;
  step: number;
  blocks: number;
  answers: Submission["answers"];
  /** marks ticked, by clip code; a clip with none ticked has no entry. Not answers: nothing waits on them. */
  marks?: Record<string, string[]>;
  seconds: number;
  keyboardUsed: boolean;
  shortcuts: boolean;
  completed: boolean;
  /** only a study with practice has it; practice answers are never stored, this flag is all that is */
  practice_done?: boolean;
}

export interface SessionController {
  /** resolves once the participant's order is known and the first screen is drawn */
  ready: Promise<void>;
  on<K extends keyof Events>(event: K, cb: Listener<K>): () => void;
  getState(): Readonly<Saved> & { kind: Step["kind"] | "loading" };
  /** forget saved progress (for a fresh session, call it and mount again) */
  reset(): void;
  destroy(): void;
}

const prefersReduced = () => {
  try {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
};

export function mountSession(el: HTMLElement, study: Study, opts: SessionOptions = {}): SessionController {
  const store = safeStorage(opts.storage);
  const key = `blindpanel:${study.id}:${study.instrument}`;
  const now = opts.now ?? (() => Date.now());
  const reduced = opts.reducedMotion ?? prefersReduced();
  const autoplay = study.parts.clips.video.autoplay === "unless_reduced_motion" && !reduced;
  const loaded = load<Saved>(store, key);
  // a host's session resumes only its own progress: another participant in this browser starts fresh
  const saved = loaded && (!opts.session || loaded.session === opts.session) ? loaded : null;
  const state: Saved = saved ?? {
    session: opts.session ?? randomUuid(),
    step: 0,
    blocks: 1,
    answers: { baseline: {}, clips: {} },
    seconds: 0,
    keyboardUsed: false,
    shortcuts: opts.keyboard ?? true,
    completed: false,
  };
  let tick = now();
  let order: ParticipantOrder | null = null;
  let steps: Step[] = [];
  let video: HTMLVideoElement | null = null;
  let destroyed = false;
  const listeners: { [K in keyof Events]: Listener<K>[] } = { complete: [], step: [] };
  const emit = <K extends keyof Events>(k: K, e: Events[K]) => listeners[k].forEach((cb) => cb(e));

  const qs = (part: Question["part"]) => study.questions.filter((q) => q.part === part);
  const scaleOf = (q: Question) => study.scales[q.scale];
  /** the number keys that answer the given questions, as the shortcut line names them: "1–5" for ordinal scales, "1–9 and 0" from ten options up */
  const numberKeys = (questions: Question[]) => {
    const top = Math.max(...questions.map((q) => scaleMax(scaleOf(q))));
    return top <= 9 ? `1–${top}` : "1–9 and 0";
  };
  const panelOf = new Map(study.panels.map((p) => [p.code, p]));
  /** a still, with its display copies as a srcset when the study lists any; srcset and sizes are set
   *  before src so the browser never starts on the original. `sizes` follows the layout in style.css */
  const still = (code: string, alt: string, sizes: string) => {
    const p = panelOf.get(code)!;
    const set = p.display?.map((d) => `${d.url} ${d.width}w`).join(", ");
    return h("img", { srcset: set, sizes: set ? sizes : null, src: p.image, alt, decoding: "async" });
  };
  const clipItem = new Map(study.parts.clips.items.map((c) => [c.code, c]));
  const practiceItems = study.parts.practice?.items ?? [];
  const practiceItem = new Map(practiceItems.map((c) => [c.code, c]));
  /** practice answers stay in this closure: nothing here is saved, exposed by getState or submitted */
  const practiceAnswers: Record<string, Record<string, number>> = {};

  const root = h("div", { class: "bp", "data-bp": "session" });
  const screen = h("section", { class: "bp-screen" });
  const live = h("div", { class: "bp-sr", "aria-live": "polite", "aria-atomic": "true" });
  root.append(screen, live);
  el.append(root);
  put(screen, h("p", { class: "bp-loading" }, "Loading…"));

  const announce = (msg: string) => {
    live.textContent = "";
    // a fresh text node after a frame, so repeated messages are read again
    setTimeout(() => (live.textContent = msg), 30);
  };
  const inPractice = () => steps[state.step]?.kind === "practice";
  /** adds the time since the last call to the session's duration, except while the visitor is in practice */
  const settle = () => {
    const t = now();
    if (!inPractice()) state.seconds += Math.max(0, (t - tick) / 1000);
    tick = t;
  };
  const persist = () => {
    settle();
    save(store, key, state);
  };

  function buildSteps() {
    if (!order) return;
    const used = order.blocks.slice(0, state.blocks);
    const nPanels = used.reduce((a, b) => a + b.baseline.length, 0);
    const nClips = used.reduce((a, b) => a + b.clips.length, 0);
    let p = 0;
    let c = 0;
    steps = [{ kind: "intro" }];
    practiceItems.forEach((it, k) => steps.push({ kind: "practice", code: it.code, n: k + 1, of: practiceItems.length }));
    used.forEach((b, i) => {
      for (const code of b.baseline) steps.push({ kind: "panel", code, n: ++p, of: nPanels });
      for (const code of b.clips) steps.push({ kind: "clip", code, n: ++c, of: nClips });
      steps.push({ kind: "end", block: i });
    });
  }

  type AnswerPart = "baseline" | "clips" | "practice";
  const answersOf = (part: AnswerPart) => (part === "practice" ? practiceAnswers : state.answers[part]);
  // practice is answered with the clip questions
  const questionsOf = (part: AnswerPart) => qs(part === "practice" ? "clips" : part);
  const answered = (part: AnswerPart, code: string) => {
    const a = answersOf(part)[code] ?? {};
    return questionsOf(part).every((q) => Number.isInteger(a[q.id]));
  };
  const stepComplete = (s: Step) =>
    s.kind === "panel" || s.kind === "clip" || s.kind === "practice" ? answered(s.kind === "panel" ? "baseline" : s.kind === "clip" ? "clips" : "practice", s.code) : true;
  // the scored part cannot be left backwards into practice: its answers are gone once it is done
  const canGoBack = (i: number) =>
    i > 0 && steps[i - 1].kind !== "intro" && steps[i - 1].kind !== "end" && !(steps[i - 1].kind === "practice" && steps[i].kind !== "practice");

  function question(q: Question, part: AnswerPart, code: string, num: number | null, onChange: () => void) {
    const name = `bp-${code}-${q.id}`;
    const current = answersOf(part)[code]?.[q.id];
    const choice = isChoice(scaleOf(q));
    const legendId = `${name}-legend`;
    const fs = h(
      "fieldset",
      { class: "bp-q", "data-q": q.id, role: choice ? "radiogroup" : null, "aria-labelledby": choice ? legendId : null },
      h("legend", { class: "bp-legend", id: choice ? legendId : null }, num ? h("span", { class: "bp-qnum" }, `${num}. `) : null, "“", rich(q.text), "”"),
      !choice && q.direction ? h("p", { class: "bp-dir" }, rich(q.direction)) : null,
      ...q.notes.map((n) => h("p", { class: "bp-note" }, rich(n))),
    );
    const scale = h("div", { class: choice ? "bp-scale bp-scale-choice" : "bp-scale" });
    scaleOf(q).labels.forEach((label, i) => {
      const v = i + 1;
      // an ordinal point is announced by its number; a choice option by the key that selects it, when it has one
      const hint = choice ? valueKey(v) : String(v);
      const input = h("input", { type: "radio", name, value: v, class: "bp-radio", checked: current === v, "aria-label": hint ? `${hint}, ${plainText(label)}` : plainText(label) });
      input.addEventListener("change", () => {
        (answersOf(part)[code] ??= {})[q.id] = v;
        onChange();
      });
      scale.append(
        h("label", { class: "bp-opt" }, input, h("span", { class: "bp-num" }, hint ?? "", hint ? h("span", { class: "bp-sr" }, ", ") : null), h("span", { class: "bp-lab" }, rich(label))),
      );
    });
    fs.append(scale);
    return fs;
  }

  /**
   * Optional ticks under a clip's questions. A plain checkbox group rather than a question: it has no
   * `bp-q` class, so the number-key handler never takes it for one, and nothing waits on it.
   */
  function marksGroup(code: string, onChange: () => void) {
    const declared = study.parts.clips.marks;
    if (!declared) return null;
    const on = new Set(state.marks?.[code] ?? []);
    const group = h(
      "fieldset",
      { class: "bp-marks", "data-bp": "marks" },
      h("legend", { class: "bp-marks-legend" }, study.parts.clips.marks_heading ?? DEFAULT_MARKS_HEADING),
    );
    const list = h("div", { class: "bp-marks-list" });
    for (const m of declared) {
      const box = h("input", { type: "checkbox", class: "bp-mark-box", value: m.id, checked: on.has(m.id) });
      box.addEventListener("change", () => {
        if (box.checked) on.add(m.id);
        else on.delete(m.id);
        // declared order, so the saved and submitted lists do not depend on the order of ticking
        const ids = declared.map((x) => x.id).filter((id) => on.has(id));
        state.marks ??= {};
        if (ids.length) state.marks[code] = ids;
        else delete state.marks[code];
        onChange();
      });
      list.append(h("label", { class: "bp-mark" }, box, h("span", {}, rich(m.label))));
    }
    group.append(list);
    return group;
  }

  function nav(i: number, nextLabel = "Next") {
    const back = h("button", { type: "button", class: "bp-btn", disabled: !canGoBack(i), "data-bp": "back" }, "Back");
    const next = h("button", { type: "button", class: "bp-btn bp-primary", disabled: !stepComplete(steps[i]), "data-bp": "next" }, nextLabel);
    back.addEventListener("click", () => go(i - 1));
    next.addEventListener("click", () => go(i + 1));
    return { el: h("div", { class: "bp-nav" }, back, h("span", { class: "bp-progress" }, progressText(i)), next), next };
  }

  function progressText(i: number) {
    const s = steps[i];
    return s.kind === "panel" || s.kind === "clip" || s.kind === "practice" ? `${s.n} of ${s.of}` : "";
  }

  function shortcutsToggle(questions: Question[]) {
    const box = h("input", { type: "checkbox", checked: state.shortcuts, "data-bp": "shortcuts" });
    box.addEventListener("change", () => {
      state.shortcuts = box.checked;
      persist();
    });
    return h(
      "label",
      { class: "bp-toggle" },
      box,
      ` Keyboard shortcuts: ${numberKeys(questions)} answer, Enter next, Shift+Enter back, Space play or pause, R replay`,
    );
  }

  function heading(text: string) {
    return h("h2", { class: "bp-h", tabindex: -1 }, text);
  }

  function renderIntro(i: number) {
    const clipQs = qs("clips");
    const start = h("button", { type: "button", class: "bp-btn bp-primary", "data-bp": "start" }, "Start");
    start.addEventListener("click", () => go(i + 1));
    const nClips = order!.blocks[0].clips.length;
    const nPanels = order!.blocks[0].baseline.length;
    const count =
      study.parts.baseline && nPanels
        ? `${nPanels} still ${nPanels === 1 ? "image" : "images"} first, then ${nClips} short clips.`
        : `${nClips} short clips.`;
    // a host that reveals nothing replaces the promise (opts.intro), or drops it (false)
    const then = opts.intro === false ? null : (opts.intro ?? "Model names stay hidden until you finish.");
    put(screen, 
      heading(study.title),
      h("p", { class: "bp-lede" }, then ? `${count} ${then}` : count),
      ...(study.parts.baseline?.intro ?? []).map((p) => h("p", {}, rich(p))),
      ...study.parts.clips.intro.map((p) => h("p", {}, rich(p))),
      ...clipQs.map((q, k) =>
        h(
          "div",
          { class: "bp-qintro" },
          h("p", { class: "bp-legend" }, h("span", { class: "bp-qnum" }, `${k + 1}. `), "“", rich(q.text), "”"),
          // a choice question's options are shown with the question itself; an ordered key would imply an order
          isChoice(scaleOf(q)) ? null : q.direction ? h("p", { class: "bp-dir" }, rich(q.direction)) : null,
          isChoice(scaleOf(q)) ? null : h("ol", { class: "bp-key" }, ...scaleOf(q).labels.map((l) => h("li", {}, rich(l)))),
          ...[...q.notes, ...q.intro_notes].map((n) => h("p", { class: "bp-note" }, rich(n))),
        ),
      ),
      h("p", { class: "bp-watch" }, h("strong", {}, rich(study.parts.clips.watch_note))),
      h("p", { class: "bp-privacy" }, rich(study.privacy)),
      shortcutsToggle(study.questions),
      h("div", { class: "bp-nav" }, h("span"), start),
    );
  }

  function renderItem(i: number, s: Extract<Step, { kind: "panel" | "clip" | "practice" }>) {
    const part: AnswerPart = s.kind === "panel" ? "baseline" : s.kind === "practice" ? "practice" : "clips";
    const { el: navEl, next } = nav(i);
    const onChange = () => {
      persist();
      const ok = stepComplete(s);
      if (ok && next.disabled) announce("All answered. Next is available.");
      next.disabled = !ok;
    };
    if (s.kind === "panel") {
      put(screen, 
        heading(`Still ${s.n} of ${s.of}`),
        h("figure", { class: "bp-still" }, still(s.code, "The still image to rate", "(min-width: 720px) 44rem, 100vw")),
      );
    } else {
      const item = (s.kind === "practice" ? practiceItem : clipItem).get(s.code)!;
      const caption = item.group !== undefined ? study.parts.clips.captions?.[item.group] : undefined;
      video = h("video", {
        src: item.video,
        muted: true,
        playsinline: true,
        loop: study.parts.clips.video.loop,
        controls: true,
        preload: "auto",
        autoplay,
        "aria-label": "Clip",
        class: "bp-video",
      });
      video.muted = true;
      put(screen, 
        heading(s.kind === "practice" ? `Practice ${s.n} of ${s.of}` : `Clip ${s.n} of ${s.of}`),
        s.kind === "practice" ? h("p", { class: "bp-practice", "data-bp": "practice" }, h("strong", {}, "Practice"), ": these answers are not saved or counted.") : null,
        ...(s.kind === "practice" && s.n === 1 ? (study.parts.practice?.intro ?? []).map((t) => h("p", {}, rich(t))) : []),
        h(
          "div",
          { class: "bp-media" },
          h("figure", {}, still(item.reference, "The original still image", "(min-width: 720px) 50vw, 100vw"), h("figcaption", {}, "Original image")),
          h("figure", {}, video, h("figcaption", {}, study.parts.clips.video.loop ? "Clip (loops)" : "Clip")),
        ),
        h("p", { class: "bp-watch" }, rich(study.parts.clips.watch_note)),
        caption ? h("p", { class: "bp-watch bp-caption" }, rich(caption)) : null,
        autoplay ? null : h("p", { class: "bp-note" }, "Autoplay is off (your system asks for reduced motion). Press play to watch."),
      );
    }
    const questions = questionsOf(part);
    questions.forEach((q, k) => put(screen, question(q, part, s.code, part !== "baseline" && questions.length > 1 ? k + 1 : null, onChange)));
    // marks go with a scored clip only: not a still, and never practice (whose answers are not kept)
    if (s.kind === "clip") put(screen, marksGroup(s.code, persist));
    put(screen, navEl, shortcutsToggle(questions));
  }

  function renderEnd(i: number, s: Extract<Step, { kind: "end" }>) {
    const rated = steps.slice(0, i).filter((x) => x.kind === "clip").length;
    const remaining = order!.blocks.slice(state.blocks).reduce((a, b) => a + b.clips.length, 0);
    const next = order!.blocks[state.blocks]?.clips.length ?? 0;
    const inBlocks = study.parts.clips.extend_size !== undefined;
    const see = h("button", { type: "button", class: "bp-btn bp-primary", "data-bp": "finish" }, opts.end?.button ?? "See where you land");
    see.addEventListener("click", finish);
    // a host's end screen (opts.end) offers no extension: the host decides what comes next
    const more =
      !opts.end && remaining && s.block === state.blocks - 1
        ? h("button", { type: "button", class: "bp-btn", "data-bp": "extend" }, inBlocks ? `Rate ${next} more` : remaining === 1 ? "Rate the last clip first" : `Rate the other ${remaining} clips first`)
        : null;
    more?.addEventListener("click", () => {
      state.blocks += 1;
      buildSteps();
      go(i + 1);
    });
    const back = h("button", { type: "button", class: "bp-btn", "data-bp": "back", disabled: !canGoBack(i) }, "Back");
    back.addEventListener("click", () => go(i - 1));
    put(screen, 
      heading(`Done: ${rated} ${rated === 1 ? "clip" : "clips"} rated`),
      h("p", {}, opts.end?.text ?? `Next you'll see which model made each clip and how your answers compare with the ${study.single_reference ? "reference rater's" : "reference panel's"}.`),
      remaining && more
        ? h(
            "p",
            {},
            inBlocks || study.single_reference
              ? `The reference panel rated all ${rated + remaining}. You can rate more first if you like.`
              : `The panel's raters each did all ${rated + remaining}. You can do the rest first if you like.`,
          )
        : null,
      h("div", { class: "bp-nav bp-nav-end" }, back, more, see),
    );
  }

  function finish() {
    persist();
    state.completed = true;
    save(store, key, state);
    const submission = buildSubmission(study, {
      session: state.session,
      order: order!,
      blocks: state.blocks,
      answers: answersForBlocks(),
      marks: marksForBlocks(),
      delivery: { autoplay, keyboard: state.keyboardUsed, seconds: state.seconds },
    });
    emit("complete", { submission, blocks: state.blocks });
  }

  /** Only the answers for the items in the finished blocks (an abandoned extension is dropped). */
  function answersForBlocks(): Submission["answers"] {
    const used = order!.blocks.slice(0, state.blocks);
    const pick = (part: "baseline" | "clips", codes: string[]) =>
      Object.fromEntries(codes.map((c) => [c, { ...state.answers[part][c] }]));
    return { baseline: pick("baseline", used.flatMap((b) => b.baseline)), clips: pick("clips", used.flatMap((b) => b.clips)) };
  }

  /** Only the marks on clips of the finished blocks, and only ids the study declares. */
  function marksForBlocks(): Record<string, string[]> {
    const declared = new Set(study.parts.clips.marks?.map((m) => m.id));
    const used = order!.blocks.slice(0, state.blocks).flatMap((b) => b.clips);
    return Object.fromEntries(used.map((c) => [c, (state.marks?.[c] ?? []).filter((id) => declared.has(id))]));
  }

  function render() {
    if (destroyed || !order) return;
    video?.pause();
    video = null;
    screen.replaceChildren();
    const i = state.step;
    const s = steps[i];
    if (s.kind === "intro") renderIntro(i);
    else if (s.kind === "end") renderEnd(i, s);
    else renderItem(i, s);
    emit("step", { index: i, kind: s.kind });
  }

  function go(i: number) {
    if (i < 0 || i >= steps.length) return;
    if (i > state.step && !stepComplete(steps[state.step])) return;
    settle();
    // leaving practice for the scored part: from here a reload resumes at the clips
    if (practiceItems.length && steps[i].kind !== "intro" && steps[i].kind !== "practice") state.practice_done = true;
    state.step = i;
    persist();
    render();
    const s = steps[i];
    const hd = screen.querySelector<HTMLElement>(".bp-h");
    hd?.focus();
    if (s.kind === "clip") announce(`Clip ${s.n} of ${s.of}`);
    else if (s.kind === "panel") announce(`Still image ${s.n} of ${s.of}`);
    else if (s.kind === "practice") announce(`Practice ${s.n} of ${s.of}`);
  }

  // practice is not part of the submission, and neither is how it was answered
  const noteKeyboard = () => {
    if (!inPractice()) state.keyboardUsed = true;
  };

  function onKey(e: KeyboardEvent) {
    if (!state.shortcuts || e.metaKey || e.ctrlKey || e.altKey || !order) return;
    const s = steps[state.step];
    const t = e.target as HTMLElement;
    const tag = t?.tagName;
    const control = tag === "BUTTON" || tag === "A" || tag === "SUMMARY" || tag === "VIDEO" || tag === "SELECT" || tag === "TEXTAREA" || (tag === "INPUT" && (t as HTMLInputElement).type !== "radio");
    const pressed = keyValue(e.key);
    if (pressed !== null && (s.kind === "panel" || s.kind === "clip" || s.kind === "practice")) {
      const sets = [...screen.querySelectorAll<HTMLFieldSetElement>("fieldset.bp-q")];
      const focused = (t?.closest?.("fieldset.bp-q") as HTMLFieldSetElement | null) ?? null;
      const target = focused ?? sets.find((f) => !f.querySelector("input:checked"));
      if (!target) return;
      const input = target.querySelector<HTMLInputElement>(`input[value="${pressed}"]`);
      if (!input) return; // that question has no such option (ordinal scales have five, choices up to twelve)
      e.preventDefault();
      noteKeyboard();
      input.checked = true;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      const label = input.closest("label")?.querySelector(".bp-lab")?.textContent ?? "";
      const num = sets.indexOf(target) + 1;
      announce(`${sets.length > 1 ? `Question ${num}: ` : ""}${e.key}, ${label}`);
      return;
    }
    if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      if (canGoBack(state.step)) {
        noteKeyboard();
        go(state.step - 1);
      }
      return;
    }
    if (e.key === "Enter" && !control) {
      if (s.kind === "intro" || ((s.kind === "panel" || s.kind === "clip" || s.kind === "practice") && stepComplete(s))) {
        e.preventDefault();
        noteKeyboard();
        go(state.step + 1);
      }
      return;
    }
    if (e.key === " " && video && !control && tag !== "INPUT" && tag !== "LABEL") {
      e.preventDefault();
      noteKeyboard();
      if (video.paused) void video.play()?.catch(() => {});
      else video.pause();
      return;
    }
    if ((e.key === "r" || e.key === "R") && video && !control) {
      e.preventDefault();
      noteKeyboard();
      video.currentTime = 0;
      void video.play()?.catch(() => {});
    }
  }
  root.addEventListener("keydown", onKey);

  const ready = participantOrder(study, state.session).then((o) => {
    if (destroyed) return;
    order = o;
    state.blocks = Math.min(state.blocks, o.blocks.length);
    buildSteps();
    state.step = Math.min(state.step, steps.length - 1);
    if (practiceItems.length && !state.practice_done) {
      // practice is not saved, so a reload partway through starts it again
      if (state.step > practiceItems.length) state.practice_done = true;
      else if (state.step > 0) state.step = 1;
    }
    save(store, key, state);
    render();
  });

  return {
    ready,
    on(event, cb) {
      (listeners[event] as Listener<typeof event>[]).push(cb);
      return () => {
        const l = listeners[event] as Listener<typeof event>[];
        l.splice(l.indexOf(cb), 1);
      };
    },
    getState: () => ({ ...state, kind: order ? steps[state.step].kind : "loading" }),
    reset: () => clear(store, key),
    destroy() {
      destroyed = true;
      video?.pause();
      root.removeEventListener("keydown", onKey);
      root.remove();
    },
  };
}
