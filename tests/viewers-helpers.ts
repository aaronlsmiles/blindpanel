import { vi } from "vitest";
import { clearCache } from "../src/viewers/cache.js";

export const take = (over: Record<string, unknown> = {}) => ({
  format: 1, take_id: "t1", clip_url: "clips/t1.mp4", fps: 24, frames: 121,
  poster_url: "p/t1.png", drawing_url: ["d/start.png", "d/end.png"], caption: "A caption from the take.",
  credit: "Made for tests", credit_note: "Nobody endorses this", original_url: "orig/t1.mp4",
  series: [0, 6, 12, 18].map((f, i) => ({ frame: f, t: f / 24, staged_frame: f, mid: [0.2, 0.3, 0.1, 0.25][i] })),
  ...over,
});

/** Answers fetch() from a map of path to JSON; counts requests. */
export function stubFetch(files: Record<string, unknown>) {
  const f = vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    return path in files ? { ok: true, status: 200, json: async () => files[path] } : { ok: false, status: 404, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", f);
  return f;
}

/** jsdom has no media pipeline: a fake one that keeps currentTime, paused and readyState, and fires the events the viewers listen for. */
export function fakeMedia() {
  const proto = HTMLMediaElement.prototype as unknown as Record<string, unknown>;
  const store = new WeakMap<object, { t: number; paused: boolean; rs: number; seeks: number[]; loads: number }>();
  const st = (v: object) => {
    let s = store.get(v);
    if (!s) store.set(v, (s = { t: 0, paused: true, rs: 0, seeks: [], loads: 0 }));
    return s;
  };
  Object.defineProperty(proto, "currentTime", { configurable: true, get() { return st(this).t; }, set(x: number) { const s = st(this); s.t = x; s.seeks.push(x); } });
  Object.defineProperty(proto, "paused", { configurable: true, get() { return st(this).paused; } });
  Object.defineProperty(proto, "readyState", { configurable: true, get() { return st(this).rs; } });
  Object.defineProperty(proto, "play", {
    configurable: true,
    value(this: HTMLMediaElement) {
      const s = st(this);
      if (s.paused) { s.paused = false; this.dispatchEvent(new Event("play")); }
      return Promise.resolve();
    },
  });
  Object.defineProperty(proto, "pause", {
    configurable: true,
    value(this: HTMLMediaElement) {
      const s = st(this);
      if (!s.paused) { s.paused = true; this.dispatchEvent(new Event("pause")); }
    },
  });
  Object.defineProperty(proto, "load", { configurable: true, value(this: HTMLMediaElement) { st(this).loads++; } });
  return {
    state: (v: HTMLMediaElement) => st(v),
    /** metadata arrives */
    ready(v: HTMLMediaElement) { st(v).rs = 4; v.dispatchEvent(new Event("loadedmetadata")); },
    ended(v: HTMLMediaElement) { v.dispatchEvent(new Event("ended")); },
  };
}

/** A controllable IntersectionObserver. */
export function fakeIntersection() {
  const all: { cb: IntersectionObserverCallback; el: Element[] }[] = [];
  class IO {
    cb: IntersectionObserverCallback;
    el: Element[] = [];
    constructor(cb: IntersectionObserverCallback) { this.cb = cb; all.push(this); }
    observe(e: Element) { this.el.push(e); }
    disconnect() { this.el = []; }
    unobserve() {}
    takeRecords() { return []; }
  }
  vi.stubGlobal("IntersectionObserver", IO);
  return {
    show: (el: Element, isIntersecting: boolean) => {
      for (const o of all) if (o.el.includes(el)) o.cb([{ target: el, isIntersecting } as IntersectionObserverEntry], o as unknown as IntersectionObserver);
    },
  };
}

export const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

export function resetViewers() {
  clearCache();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
}
