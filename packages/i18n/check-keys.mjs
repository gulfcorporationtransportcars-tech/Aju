// Fails if the Arabic and English files don't have exactly the same keys.
import { readFileSync } from "node:fs";
const flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [`${p}${k}`]));
let failed = false;
for (const app of ["admin"]) {
  const en = new Set(flat(JSON.parse(readFileSync(new URL(`./${app}/en.json`, import.meta.url)))));
  const ar = new Set(flat(JSON.parse(readFileSync(new URL(`./${app}/ar.json`, import.meta.url)))));
  const missingAr = [...en].filter((k) => !ar.has(k));
  const missingEn = [...ar].filter((k) => !en.has(k));
  if (missingAr.length || missingEn.length) {
    failed = true;
    console.error(`${app}: missing in ar.json: ${missingAr.join(", ") || "none"}; missing in en.json: ${missingEn.join(", ") || "none"}`);
  } else console.log(`${app}: ${en.size} keys match in English and Arabic`);
}
process.exit(failed ? 1 : 0);
