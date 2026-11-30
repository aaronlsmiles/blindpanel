import { h } from "../ui/dom.js";
import { loadTake } from "./cache.js";
import { durationOf, frameForTime, frameOfMediaTime, frameStart, holdTime, timeFor, wrap } from "./clock.js";
import type { Take } from "./take.js";

// Importing this module in Node (an Astro frontmatter, a type check) must not throw.
export const ElementBase = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement;

interface Clip {
  video: HTMLVideoElement;
  fps: number;
  frames: number | null;
  take: Take | null;
  kicked: boolean;
  target: number | null;
}

/** What a scrubber needs to know about the clock. */
export interface ClipInfo {
  fps: number;
  frames: number;
  /** seconds: the longest of the clips */
  duration: number;
  take: Take | null;
}

type VideoVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, md: { mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (h: number) => void;
};

const SPEEDS = [0.25, 0.5, 1];

/** Only web links are made clickable: a take file is data from elsewhere. */
function safeHref(u: string): string | null {
  try {
    const p = new URL(u, document.baseURI).protocol;
    return p === "https:" || p === "http:" ? u : null;
  } catch {
    return null;
  }
}

const num = (el: Element, name: string) => {
  const v = Number(el.getAttribute(name));
  return el.hasAttribute(name) && Number.isFinite(v) && v > 0 ? v : null;
};

export class BpClipCompare extends ElementBase {
  /** set once the clips are known; a `bp-take` event announces every change */
  info: ClipInfo | null = null;
  /** the primary clip's current frame, 0-based */
  frame = 0;
  #clips: Clip[] = [];
  #built = false;
  #loading = 0;
  #abort: AbortController | null = null;
  #io: IntersectionObserver | null = null;
  #loop = { on: false, handle: 0, raf: false };
  #rate = 1;
  #autoplay = false;
  #ui = { play: null as HTMLButtonElement | null, readout: null as HTMLElement | null, speeds: [] as HTMLButtonElement[] };

  connectedCallback() {
    // an element upgraded while the page is still being parsed may not have its children yet
    if (document.readyState === "loading") return document.addEventListener("DOMContentLoaded", () => this.connectedCallback(), { once: true });
    if (this.#built) return this.#wire();
    const a = this.getAttribute("src");
    const b = this.getAttribute("src-b");
    if (!a) return this.#build(null, null);
    const n = ++this.#loading;
    Promise.all([loadTake(a), b ? loadTake(b) : Promise.resolve(null)]).then(
      ([ta, tb]) => n === this.#loading && this.isConnected && this.#build(ta, tb),
      (err: Error) => n === this.#loading && this.#fail(err),
    );
  }

  disconnectedCallback() {
    this.#loading++;
    this.pause();
    this.#abort?.abort();
    this.#io?.disconnect();
    this.#stopLoop();
  }

  get clock() {
    return this.info?.duration ?? 0;
  }

  // ---- building

  #fail(err: Error) {
    this.setAttribute("data-bp-state", "error");
    this.append(h("p", { class: "bpv-error", role: "status" }, `The clip's data could not be loaded (${err.message}).`));
  }

  #build(ta: Take | null, tb: Take | null) {
    this.#built = true;
    this.setAttribute("data-bp-state", "ready");
    if (!this.hasAttribute("role")) this.setAttribute("role", "group");
    if (!this.hasAttribute("aria-label") && !this.hasAttribute("aria-labelledby")) this.setAttribute("aria-label", "Clip comparison");
    this.#autoplay = this.hasAttribute("autoplay");

    let videos = [...this.querySelectorAll("video")].slice(0, 2);
    const takes = [ta, tb];
    if (!videos.length && ta) videos = this.#generate(ta, tb);
    if (!videos.length) return;

    const ratio = (ta?.width && ta.height ? `${ta.width} / ${ta.height}` : this.getAttribute("aspect")) ?? null;
    if (ratio) this.style.setProperty("--bpv-ratio", ratio);
    this.#clips = videos.map((video, i) => {
      const t = takes[i] ?? null;
      const sfx = i ? "-b" : "";
      this.#autoplay ||= video.hasAttribute("autoplay");
      this.#enhance(video, t, videos.length > 1 ? (i ? "Second clip" : "First clip") : "Clip");
      return { video, take: t, fps: t?.fps ?? num(this, `fps${sfx}`) ?? 24, frames: t?.frames ?? num(this, `frames${sfx}`), kicked: false, target: null };
    });

    this.#addControls(takes);
    this.#wire();
    this.#publish();
    this.#emit(0);
  }

  #generate(ta: Take, tb: Take | null): HTMLVideoElement[] {
    const drawings = ta.drawing_url ? [ta.drawing_url].flat() : [];
    const media = h("div", { class: "bpv-media", "data-bp-generated": "" });
    const panelLabels = drawings.length === 1 ? ["Source"] : drawings.length === 2 ? ["Start", "End"] : drawings.map((_, i) => `Panel ${i + 1}`);
    if (drawings.length)
      media.append(
        h("div", { class: "bpv-panels" }, ...drawings.map((src, i) =>
          h("figure", { class: "bpv-panel" },
            h("img", { src, alt: drawings.length > 1 ? `Source panel ${i + 1} of ${drawings.length}` : "Source panel", loading: "lazy", decoding: "async" }),
            h("figcaption", { class: "bpv-label" }, panelLabels[i])))),
      );
    const takes = [ta, tb].filter((t): t is Take => !!t);
    const videos = takes.map((t) => h("video", { src: t.clip_url, width: t.width, height: t.height }));
    const clipLabels = [this.getAttribute("label") ?? (takes.length > 1 ? "Clip A" : "Clip"), this.getAttribute("label-b") ?? "Clip B"];
    media.append(
      h("div", { class: "bpv-clips", style: `--bpv-n: ${videos.length}` }, ...videos.map((v, i) =>
        h("figure", { class: "bpv-clip" }, v, h("figcaption", { class: "bpv-label" }, clipLabels[i])))),
    );
    this.prepend(media);
    return videos;
  }

  #enhance(v: HTMLVideoElement, t: Take | null, label: string) {
    for (const a of ["controls", "autoplay", "loop"]) v.removeAttribute(a);
    v.controls = false;
    v.muted = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    if (!v.hasAttribute("preload")) v.preload = "none";
    if (t?.poster_url && !v.hasAttribute("poster")) v.poster = t.poster_url;
    if (!v.getAttribute("src") && !v.querySelector("source") && t) v.src = t.clip_url;
    if (!v.hasAttribute("aria-label") && !v.hasAttribute("aria-labelledby")) v.setAttribute("aria-label", label);
  }

  #addControls(takes: (Take | null)[]) {
    const two = this.#clips.length > 1;
    const play = h("button", { type: "button", class: "bpv-btn bpv-play", "data-act": "play", onclick: () => this.toggle() }, "Play");
    const readout = h("span", { class: "bpv-readout", "data-bp-readout": "" });
    const speeds = SPEEDS.map((r) =>
      h("button", { type: "button", class: "bpv-btn", "aria-label": `${r}×`, "aria-pressed": String(r === 1), "data-rate": r, onclick: () => this.setRate(r) }, r === 1 ? "1×" : String(r)));
    const bar = h(
      "div", { class: "bpv-controls", role: "group", "aria-label": "Playback" },
      play,
      h("span", { class: "bpv-step" },
        h("button", { type: "button", class: "bpv-btn bpv-icon", "aria-label": "Previous frame", "data-act": "prev", onclick: () => this.step(-1) }, "‹"),
        h("button", { type: "button", class: "bpv-btn bpv-icon", "aria-label": "Next frame", "data-act": "next", onclick: () => this.step(1) }, "›")),
      h("button", { type: "button", class: "bpv-btn bpv-restart", "aria-label": two ? "Play both from the start" : "Play from the start", "data-act": "restart", onclick: () => this.playFromStart() }, "↺ Start"),
      h("span", { class: "bpv-speeds", role: "group", "aria-label": "Speed" }, ...speeds),
      readout,
    );
    const lines = takes.flatMap((t, i) => {
      if (!t || !(t.credit || t.credit_note || t.original_url)) return [];
      const href = t.original_url ? safeHref(t.original_url) : null;
      const parts: (Node | string)[] = [t.credit, t.credit_note].filter((x): x is string => !!x);
      const out: (Node | string)[] = [];
      parts.forEach((p, j) => out.push(j ? " · " : "", p));
      if (href) out.push(out.length ? " · " : "", h("a", { href, rel: "noopener" }, "original file"));
      return [h("span", { class: "bpv-credit-line", "data-bp-credit": i }, two ? `${i ? "Second" : "First"} clip: ` : "", ...out)];
    });
    const credit = lines.length ? h("p", { class: "bpv-credit" }, ...lines) : null;

    let caption = this.querySelector<HTMLElement>(":is([data-bp-caption], figcaption):not(.bpv-label)");
    if (!caption && takes[0]?.caption) {
      caption = h("p", { class: "bpv-caption", "data-bp-caption": "" }, takes[0].caption);
      this.append(caption);
    }
    // the toolbar goes directly under the clip(s): in the generated layout it is part of the media grid,
    // in the author's markup it follows the last video
    const media = this.querySelector(".bpv-media[data-bp-generated]");
    if (media) media.append(bar);
    else this.#clips[this.#clips.length - 1].video.after(bar);
    if (credit) {
      if (caption) caption.before(credit);
      else (media ?? bar).after(credit);
    }
    this.#ui = { play, readout, speeds };
  }

  // ---- clock

  #framesOf(c: Clip) {
    if (c.frames) return c.frames;
    const d = c.video.duration;
    return Number.isFinite(d) && d > 0 ? Math.max(1, Math.round(d * c.fps)) : 1;
  }

  /** The longer clip keeps the time; the other follows it. */
  #driver(): Clip {
    const [a, b] = this.#clips;
    return b && durationOf(this.#framesOf(b), b.fps) > durationOf(this.#framesOf(a), a.fps) ? b : a;
  }

  #publish() {
    const a = this.#clips[0];
    this.info = {
      fps: a.fps,
      frames: this.#framesOf(a),
      duration: Math.max(...this.#clips.map((c) => durationOf(this.#framesOf(c), c.fps))),
      take: a.take,
    };
    this.dispatchEvent(new CustomEvent("bp-take", { bubbles: true, detail: this.info }));
  }

  #emit(frame: number) {
    const a = this.#clips[0];
    this.frame = frame;
    const n = this.#framesOf(a);
    const t = frameStart(frame, a.fps);
    if (this.#ui.readout) {
      const b = this.#clips[1];
      const other = b ? ` · B ${frameForTime(t, b.fps, this.#framesOf(b))} / ${this.#framesOf(b)}` : "";
      this.#ui.readout.textContent = `frame ${frame} / ${n} · ${t.toFixed(2)} s${other}`;
    }
    this.dispatchEvent(new CustomEvent("bp-timeupdate", { bubbles: true, detail: { t, frame } }));
  }

  /** Follow the driver: put the other clip at the shared time, or hold it on its last frame once it has run out. */
  #follow(t: number) {
    const d = this.#driver();
    for (const c of this.#clips) {
      if (c === d) continue;
      const v = c.video;
      const n = this.#framesOf(c);
      if (t >= durationOf(n, c.fps)) {
        if (!v.paused) v.pause();
        continue;
      }
      if (v.readyState >= 1 && Math.abs(v.currentTime - t) > 1.5 / Math.min(c.fps, d.fps)) v.currentTime = holdTime(t, c.fps, n);
      if (!d.video.paused && v.paused) v.play().catch(() => undefined);
    }
  }

  #onFrame(mediaTime: number) {
    const a = this.#clips[0];
    const n = this.#framesOf(a);
    const f = this.#driver() === a ? Math.min(n - 1, frameOfMediaTime(mediaTime, a.fps)) : frameForTime(mediaTime, a.fps, n);
    this.#follow(mediaTime);
    this.#emit(f);
  }

  #startLoop() {
    if (this.#loop.on) return;
    this.#loop.on = true;
    const next = () => {
      const v = this.#driver().video as VideoVFC;
      if (!this.#loop.on || v.paused) {
        this.#loop.on = false;
        return;
      }
      if (v.requestVideoFrameCallback) {
        this.#loop.raf = false;
        this.#loop.handle = v.requestVideoFrameCallback((_now, md) => (this.#onFrame(md.mediaTime), next()));
      } else {
        this.#loop.raf = true;
        this.#loop.handle = requestAnimationFrame(() => (this.#onFrame(v.currentTime), next()));
      }
    };
    next();
  }

  #stopLoop() {
    if (!this.#loop.on) return;
    this.#loop.on = false;
    const v = this.#driver().video as VideoVFC;
    if (this.#loop.raf) cancelAnimationFrame(this.#loop.handle);
    else v.cancelVideoFrameCallback?.(this.#loop.handle);
  }

  #wire() {
    this.#abort = new AbortController();
    const opts = { signal: this.#abort.signal };
    for (const c of this.#clips) {
      const v = c.video;
      v.addEventListener("play", () => this.#playing(), opts);
      v.addEventListener("pause", () => this.#playing(), opts);
      v.addEventListener("ended", () => this.#ended(c), opts);
      v.addEventListener(
        "seeked",
        () => {
          if (c === this.#driver() && v.paused) this.#emit(frameForTime(v.currentTime, this.#clips[0].fps, this.#framesOf(this.#clips[0])));
        },
        opts,
      );
      v.addEventListener(
        "loadedmetadata",
        () => {
          if (c.target !== null) v.currentTime = c.target;
          c.target = null;
          if (!c.frames) this.#publish();
        },
        opts,
      );
      v.defaultPlaybackRate = v.playbackRate = this.#rate;
    }
    this.addEventListener("bp-seek", (e) => this.seekTime((e as CustomEvent<{ t: number }>).detail.t), opts);
    if (typeof IntersectionObserver !== "undefined") {
      this.#io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) this.pause();
          else if (this.#autoplay && !this.#reducedMotion()) {
            this.#autoplay = false;
            this.play();
          }
        }
      });
      this.#io.observe(this);
    }
  }

  #reducedMotion() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  #playing() {
    const d = this.#driver().video;
    if (this.#ui.play) this.#ui.play.textContent = d.paused ? "Play" : "Pause";
    if (d.paused) {
      this.#stopLoop();
      // the last frame announced can trail the one on screen by a frame; stepping starts from what is shown
      const a = this.#clips[0];
      if (d.readyState >= 1) this.#emit(frameForTime(d.currentTime, a.fps, this.#framesOf(a)));
    } else this.#startLoop();
    this.toggleAttribute("data-bp-playing", !d.paused);
  }

  #ended(c: Clip) {
    if (c !== this.#driver()) return;
    this.pause();
    this.#emit(this.#framesOf(this.#clips[0]) - 1);
  }

  /** Put a clip's own video at time t. Before its metadata has arrived, remember the latest target and start loading. */
  #at(c: Clip, t: number) {
    const v = c.video;
    if (v.readyState >= 1) {
      v.currentTime = t;
      return;
    }
    c.target = t;
    if (!c.kicked) {
      c.kicked = true;
      v.preload = "auto";
      v.load();
    }
  }

  #seekFrame(n: number) {
    const a = this.#clips[0];
    const f = Math.max(0, Math.min(this.#framesOf(a) - 1, n));
    const t = timeFor(f, a.fps);
    for (const c of this.#clips) this.#at(c, holdTime(t, c.fps, this.#framesOf(c)));
    this.#emit(f);
  }

  // ---- the element's API

  play() {
    if (!this.#clips.length) return;
    const d = this.#driver().video;
    if (d.ended || (Number.isFinite(d.duration) && d.currentTime >= d.duration - 1e-3)) this.#seekFrame(0);
    for (const c of this.#clips) {
      if (c.video.readyState < 1 && !c.kicked) {
        c.kicked = true;
        c.video.preload = "auto";
      }
      c.video.play().catch(() => undefined);
    }
  }

  pause() {
    for (const c of this.#clips) c.video.pause();
  }

  toggle() {
    if (this.#driver().video.paused) this.play();
    else this.pause();
  }

  /** Step the primary clip by whole frames, looping at the ends. */
  step(d: number) {
    if (!this.#clips.length) return;
    this.pause();
    this.#seekFrame(wrap(this.frame + d, this.#framesOf(this.#clips[0])));
  }

  seekFrame(n: number) {
    if (this.#clips.length) this.#seekFrame(n);
  }

  /** Seek to the frame the primary clip shows at time t (seconds). */
  seekTime(t: number) {
    if (!this.#clips.length) return;
    const a = this.#clips[0];
    this.#seekFrame(frameForTime(t, a.fps, this.#framesOf(a)));
  }

  playFromStart() {
    this.#seekFrame(0);
    this.play();
  }

  setRate(r: number) {
    this.#rate = r;
    for (const c of this.#clips) c.video.defaultPlaybackRate = c.video.playbackRate = r;
    for (const b of this.#ui.speeds) b.setAttribute("aria-pressed", String(Number(b.dataset.rate) === r));
  }
}
