// Fails if the Arabic and English files don't have exactly the same keys, or if any message
// can't be parsed (e.g. an unescaped "{" — write literal braces inside single quotes: '{{name}}').
import { readFileSync } from "node:fs";
import { IntlMessageFormat } from "intl-messageformat";

const flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));
let anyFailed = false;
for (const app of ["admin", "web"]) {
  let failed = false;
  const files = Object.fromEntries(["en", "ar"].map((l) => [l, new Map(flat(JSON.parse(readFileSync(new URL(`./${app}/${l}.json`, import.meta.url)))))]));
  const missingAr = [...files.en.keys()].filter((k) => !files.ar.has(k));
  const missingEn = [...files.ar.keys()].filter((k) => !files.en.has(k));
  if (missingAr.length || missingEn.length) {
    failed = true;
    console.error(`${app}: missing in ar.json: ${missingAr.join(", ") || "none"}; missing in en.json: ${missingEn.join(", ") || "none"}`);
  }
  for (const [locale, map] of Object.entries(files)) {
    for (const [key, text] of map) {
      try {
        new IntlMessageFormat(text, locale);
      } catch (e) {
        failed = true;
        console.error(`${app}/${locale}.json ${key}: ${e.message}`);
      }
    }
  }
  if (!failed) console.log(`${app}: ${files.en.size} keys match in English and Arabic, and every message parses`);
  anyFailed ||= failed;
}
process.exit(anyFailed ? 1 : 0);
