import { BpClipCompare } from "./clip-compare.js";
import { BpScrubber } from "./scrubber.js";

export { BpClipCompare, type ClipInfo } from "./clip-compare.js";
export { BpScrubber } from "./scrubber.js";
export { loadTake, loadTakesIndex } from "./cache.js";
export type { Take, SeriesPoint, TakesIndex } from "./take.js";

/** Registers <bp-clip-compare> and <bp-scrubber>. Safe to call twice, and in Node (where it does nothing). */
export function defineViewers() {
  if (typeof customElements === "undefined") return;
  if (!customElements.get("bp-clip-compare")) customElements.define("bp-clip-compare", BpClipCompare);
  if (!customElements.get("bp-scrubber")) customElements.define("bp-scrubber", BpScrubber);
}
