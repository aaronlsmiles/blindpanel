// Frame and time maths for the viewers' shared clock. The clock runs in seconds; each clip turns the
// shared time into its own frame, so two clips with different fps or frame counts stay together.

/** Frame index for a currentTime we set ourselves (a mid-frame seek). */
export const frameAt = (t: number, fps: number) => Math.floor(t * fps + 1e-3);
/** Frame index for a presented frame's media time (its timestamp is n / fps). */
export const frameOfMediaTime = (t: number, fps: number) => Math.round(t * fps);
/** Seek target for frame n: mid-frame, so the decoder lands on n whichever way it rounds. */
export const timeFor = (n: number, fps: number) => (n + 0.5) / fps;
export const wrap = (n: number, count: number) => ((n % count) + count) % count;
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** The frame a clip shows at the shared time; a shorter clip holds its last frame. */
export const frameForTime = (t: number, fps: number, frames: number) => clamp(frameAt(t, fps), 0, frames - 1);
/** Where to put a clip's own video for the shared time: a shorter clip is held on its last frame. */
export const holdTime = (t: number, fps: number, frames: number) => Math.min(Math.max(t, 0), timeFor(frames - 1, fps));
export const durationOf = (frames: number, fps: number) => frames / fps;
/** The frame's own start time, which is what the viewers announce. */
export const frameStart = (n: number, fps: number) => n / fps;
