// The zod schema for a take, for a bench or a test that validates take files. A page that only plays
// takes imports `blindpanel/viewers` instead and never loads zod.
export { Take, SeriesPoint, TakesIndex, takeJsonSchema } from "./take.js";
