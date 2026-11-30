// Regenerates schema/study.schema.json and schema/take.schema.json from the zod schemas (run after `npm run build`).
import { writeFileSync } from "node:fs";
import { studyJsonSchema } from "../dist/core/schema.js";
import { takeJsonSchema } from "../dist/viewers/take.js";

for (const [name, schema] of [["study", studyJsonSchema()], ["take", takeJsonSchema()]]) {
  const out = new URL(`../schema/${name}.schema.json`, import.meta.url);
  writeFileSync(out, JSON.stringify(schema, null, 2) + "\n");
  console.log(`wrote ${out.pathname}`);
}
