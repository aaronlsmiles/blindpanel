import { h } from "../ui/dom.js";
import { ElementBase, type ClipInfo } from "./clip-compare.js";
import { clamp, frameForTime, frameStart } from "./clock.js";
import { baselineOf, layoutOf, pathOf, sampleAt, samplesOf, stepSample, timeAtX, type Layout, type Sample } from "./curve.js";

const SVG = "http://www.w3.org/2000/svg";
const M = { l: 38, r: 12, t: 10, b: 22 };
const FALLBACK_WIDTH = 640;
const HEIGHT = 128;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function niceStep(raw: number) {
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

/**
 * A curve of one per-frame measure under a clip, with the clip's frame 0 level as a baseline.
 * It follows the <bp-clip-compare> named by `for` through events only: it listens for the clip's
 * `bp-take` and `bp-timeupdate`, and asks it to move with `bp-seek`.
 */
export class BpScrubber extends ElementBase {
  static observedAttributes = ["for", "measure", "measure-label", "break-frame", "break-label"];

  #series: Record<string, unknown>[] | null = null;
  #info: ClipInfo | null = null;
  #frame = 0;
  #samples: Sample[] = [];
  #layout: Layout | null = null;
  #abort: AbortController | null = null;
  #ro: ResizeObserver | null = null;
  #dragging = false;
  #lastAsked = -1;
  #ui: { curve: HTMLElement; svgBox: SVGSVGElement; playhead: SVGLineElement } | null = null;

  /** A series to draw instead of the clip's own: points of `{ t, <measure>, ... }`, t in seconds. */
  get series() {
    return this.#series ?? (this.#info?.take?.series as Record<string, unknown>[] | null | undefined) ?? null;
  }
  set series(v: Record<string, unknown>[] | null) {
    this.#series = v;
    this.#render();
  }

  get #target() {
    const id = this.getAttribute("for");
    return id ? document.getElementById(id) : null;
  }
  get #measure() {
    return this.getAttribute("measure") ?? "mid";
  }
  get #label() {
    return this.getAttribute("measure-label") ?? "mid-grey";
  }

  connectedCallback() {
    this.#abort = new AbortController();
    const opts = { signal: this.#abort.signal };
    const mine = (e: Event) => !!this.getAttribute("for") && (e.target as Element | null)?.id === this.getAttribute("for");
    document.addEventListener("bp-take", (e) => {
      if (!mine(e)) return;
      this.#info = (e as CustomEvent<ClipInfo>).detail;
      this.#render();
    }, opts);
    document.addEventListener("bp-timeupdate", (e) => {
      if (mine(e)) this.#setFrame((e as CustomEvent<{ frame: number }>).detail.frame);
    }, opts);
    // the clip may have announced itself before this element was upgraded
    const t = this.#target as (HTMLElement & { info?: ClipInfo | null; frame?: number }) | null;
    if (t?.info) {
      this.#info = t.info;
      this.#frame = t.frame ?? 0;
    }
    this.#render();
  }

  disconnectedCallback() {
    this.#abort?.abort();
    this.#ro?.disconnect();
    this.#ro = null;
  }

  attributeChangedCallback() {
    if (this.isConnected) this.#render();
  }

  // ---- drawing

  #render() {
    this.#ro?.disconnect();
    this.#ro = null;
    this.#ui = null;
    const info = this.#info;
    if (!info) return void this.replaceChildren(h("p", { class: "bpv-empty", "aria-busy": "true" }, "Loading the curve."));
    this.#samples = samplesOf(this.series ?? [], this.#measure, info.fps, info.frames);
    if (!this.#samples.some((s) => s.v !== null)) {
      this.replaceChildren(h("p", { class: "bpv-empty" }, "This take has no per-frame measure, so there is no curve to show."));
      return;
    }
    const svgBox = svg("svg", { class: "bpv-svg", "aria-hidden": "true", focusable: "false" });
    const curve = h("div", {
      class: "bpv-curve", role: "slider", tabindex: "0",
      "aria-label": this.getAttribute("aria-label") ?? `Position in the clip, on the ${this.#label} curve`,
      "aria-valuemin": 0, "aria-valuemax": Math.max(0, info.frames - 1),
    }, svgBox);
    curve.addEventListener("pointerdown", (e) => this.#down(e));
    curve.addEventListener("pointermove", (e) => this.#dragging && this.#ask(e.clientX));
    const up = () => (this.#dragging = false);
    curve.addEventListener("pointerup", up);
    curve.addEventListener("pointercancel", up);
    curve.addEventListener("keydown", (e) => this.#key(e));
    this.replaceChildren(curve, this.#table());
    this.#ui = { curve, svgBox, playhead: svg("line") };
    this.#draw(curve.clientWidth || FALLBACK_WIDTH);
    if (typeof ResizeObserver !== "undefined") {
      this.#ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect.width ?? 0);
        if (w > 0 && w !== this.#layout?.width) this.#draw(w);
      });
      this.#ro.observe(curve);
    }
  }

  #draw(width: number) {
    const info = this.#info!;
    const ui = this.#ui!;
    const L = layoutOf(this.#samples, info.duration, width, HEIGHT, M);
    this.#layout = L;
    const root = ui.svgBox;
    root.setAttribute("viewBox", `0 0 ${width} ${HEIGHT}`);
    root.replaceChildren();
    for (const v of L.ticks) {
      root.append(
        svg("line", { class: "bpv-grid", x1: M.l, x2: width - M.r, y1: L.y(v), y2: L.y(v) }),
        svg("text", { x: M.l - 6, y: L.y(v), dy: "0.32em", "text-anchor": "end" }, String(+v.toPrecision(3))),
      );
    }
    const step = niceStep(info.duration / Math.max(2, Math.floor((width - M.l - M.r) / 80)));
    for (let t = 0; t <= info.duration + 1e-9; t += step)
      root.append(svg("text", { x: L.x(t), y: HEIGHT - 6, "text-anchor": t === 0 ? "start" : "middle" }, `${+t.toFixed(3)}${t === 0 ? " s" : ""}`));

    const base = baselineOf(this.#samples);
    if (base !== null) {
      root.append(
        svg("line", { class: "bpv-base", x1: M.l, x2: width - M.r, y1: L.y(base), y2: L.y(base) }),
        svg("text", { x: width - M.r - 2, y: L.y(base) - 4, "text-anchor": "end" }, "frame 0"),
      );
    }
    root.append(svg("path", { class: "bpv-curve-line", d: pathOf(this.#samples, L) }));
    this.#mark(root, L, info);
    ui.playhead = svg("line", { class: "bpv-playhead", y1: M.t, y2: HEIGHT - M.b, x1: 0, x2: 0 });
    root.append(ui.playhead);
    this.#setFrame(this.#frame);
  }

  #mark(root: SVGElement, L: Layout, info: ClipInfo) {
    const f = Number(this.getAttribute("break-frame"));
    if (!this.hasAttribute("break-frame") || !Number.isFinite(f)) return;
    const t = frameStart(clamp(f, 0, info.frames - 1), info.fps);
    const near = sampleAt(this.#samples, t);
    if (!near || near.v === null) return;
    const x = L.x(t);
    const y = L.y(near.v);
    root.append(svg("line", { class: "bpv-mark-line", x1: x, x2: x, y1: M.t, y2: HEIGHT - M.b }), svg("circle", { class: "bpv-mark", cx: x, cy: y, r: 4 }));
    const raw = this.getAttribute("break-label");
    if (!raw) return;
    // the label goes on whichever side of the marker has more room, and is cut to fit it
    const roomRight = L.width - M.r - x - 7;
    const roomLeft = x - 7 - M.l;
    const right = roomLeft > roomRight;
    const room = Math.max(24, right ? roomLeft : roomRight);
    const text = svg("text", { class: "bpv-mark-label", x: x + (right ? -7 : 7), y: M.t + 10, "text-anchor": right ? "end" : "start" }, raw);
    root.append(text);
    let n = raw.length;
    const width = () => (typeof text.getComputedTextLength === "function" ? text.getComputedTextLength() : n * 6.5);
    while (n > 1 && width() > room && root.isConnected) text.textContent = `${raw.slice(0, --n).trimEnd()}…`;
  }

  #table() {
    const rows = this.#samples.map((s) =>
      h("tr", {}, h("td", {}, String(s.frame)), h("td", {}, (s.t).toFixed(2)), h("td", {}, s.v === null ? "no value" : String(+s.v.toPrecision(4)))));
    return h("details", { class: "bpv-details" },
      h("summary", {}, "Values as a table"),
      h("div", { class: "bpv-table-scroll", role: "region", tabindex: "0", "aria-label": `${this.#label} by frame` },
        h("table", { class: "bpv-table" },
          h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Frame"), h("th", { scope: "col" }, "Time (s)"), h("th", { scope: "col" }, this.#label))),
          h("tbody", {}, ...rows))),
    );
  }

  // ---- following the clip

  #setFrame(frame: number) {
    this.#frame = frame;
    const info = this.#info;
    const ui = this.#ui;
    const L = this.#layout;
    if (!info || !ui || !L) return;
    const t = frameStart(frame, info.fps);
    const x = L.x(t);
    ui.playhead.setAttribute("x1", String(x));
    ui.playhead.setAttribute("x2", String(x));
    const near = sampleAt(this.#samples, t);
    ui.curve.setAttribute("aria-valuenow", String(frame));
    ui.curve.setAttribute(
      "aria-valuetext",
      `frame ${frame} of ${info.frames}, ${t.toFixed(2)} s${near?.v != null ? `, ${this.#label} ${near.v.toFixed(2)}` : ""}`,
    );
  }

  // ---- asking the clip to move

  #seek(t: number) {
    this.#target?.dispatchEvent(new CustomEvent("bp-seek", { detail: { t } }));
  }

  #ask(clientX: number) {
    const L = this.#layout;
    const info = this.#info;
    if (!L || !info || !this.#ui) return;
    const box = this.#ui.svgBox.getBoundingClientRect();
    const t = timeAtX(((clientX - box.left) / (box.width || L.width)) * L.width, L);
    const f = frameForTime(t, info.fps, info.frames);
    if (f === this.#lastAsked && this.#dragging) return;
    this.#lastAsked = f;
    this.#seek(t);
  }

  #down(e: PointerEvent) {
    this.#dragging = true;
    this.#lastAsked = -1;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    this.#ask(e.clientX);
  }

  #key(e: KeyboardEvent) {
    const info = this.#info;
    if (!info) return;
    const fwd = e.key === "ArrowRight" || e.key === "ArrowUp";
    const back = e.key === "ArrowLeft" || e.key === "ArrowDown";
    let frame: number | null = null;
    if (fwd || back) {
      const dir = fwd ? 1 : -1;
      frame = e.shiftKey ? clamp(this.#frame + dir, 0, info.frames - 1) : (stepSample(this.#samples, this.#frame, dir)?.frame ?? null);
    } else if (e.key === "Home") frame = 0;
    else if (e.key === "End") frame = info.frames - 1;
    else return;
    e.preventDefault();
    if (frame !== null) this.#seek(frameStart(frame, info.fps));
  }
}
