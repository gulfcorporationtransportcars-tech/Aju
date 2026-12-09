import type { Field } from "./types";

/** Set a value at a dotted path, creating objects and arrays on the way ("lines.0.qty"). */
export function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split(".");
  let cur: Record<string, unknown> | unknown[] = target;
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    const key: string | number = /^\d+$/.test(part) ? Number(part) : part;
    if (last) {
      (cur as Record<string | number, unknown>)[key] = value;
      return;
    }
    const nextIsIndex = /^\d+$/.test(parts[i + 1]);
    const existing = (cur as Record<string | number, unknown>)[key];
    if (existing === undefined) (cur as Record<string | number, unknown>)[key] = nextIsIndex ? [] : {};
    cur = (cur as Record<string | number, unknown>)[key] as Record<string, unknown>;
  });
}

/** Turn one submitted text value into the type the API expects. undefined = leave out. */
export function convert(field: Field, raw: string | undefined, clearEmpty = false): unknown {
  if (field.type === "const") return field.value;
  if (field.type === "display") return undefined;
  if (field.type === "multiselect" && (raw ?? "") === "") return [];
  if (field.type === "checkbox") return raw === "on" || raw === "true";
  const v = (raw ?? "").trim();
  if (v === "") return clearEmpty ? null : undefined;
  switch (field.type) {
    case "json":
      try {
        return JSON.parse(v);
      } catch {
        return v; // the API rejects it with a clear message
      }
    case "datetime":
      // "2026-12-10T14:00" typed in the panel means Dubai time
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+04:00` : v;
    case "number":
      return Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : v;
    case "decimal":
    case "percent":
      return Number.isFinite(Number(v)) ? Number(v) : v;
    case "money":
      return v.replace(/,/g, ""); // API accepts "1234.50"
    case "multiselect":
      return v.split("\u001f").filter(Boolean);
    case "tags":
      return v
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    default:
      return v;
  }
}

/**
 * Build the request body from the submitted form, using only the fields the form declares
 * (anything else the browser sends is ignored). Line rows that are entirely empty are dropped.
 */
export function buildBody(fields: Field[], data: Map<string, string>, clearEmpty = false): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === "lines") {
      const rows: Record<string, unknown>[] = [];
      const indexes = new Set<number>();
      for (const key of data.keys()) {
        const m = new RegExp(`^${escape(f.name)}\\.(\\d+)\\.`).exec(key);
        if (m) indexes.add(Number(m[1]));
      }
      for (const i of [...indexes].sort((a, b) => a - b)) {
        const row: Record<string, unknown> = {};
        let filled = false;
        for (const sub of f.fields ?? []) {
          const raw = data.get(`${f.name}.${i}.${sub.name}`);
          // Fixed and page-set values don't make a row "filled"; only what the user typed does
          if (sub.type !== "const" && sub.type !== "checkbox" && sub.type !== "hidden" && (raw ?? "").trim() !== "") filled = true;
          const v = convert(sub, raw);
          if (v !== undefined) setPath(row, sub.name, v);
        }
        if (filled) rows.push(row);
      }
      setPath(body, f.name, rows);
      continue;
    }
    // A copied value is read and converted like the field it comes from (e.g. money "3,276.00" → "3276.00")
    const source = f.from ? (fields.find((x) => x.name === f.from) ?? f) : f;
    const v = convert(f.from ? { ...source, name: f.name } : f, data.get(f.from ?? f.name), clearEmpty);
    if (v === undefined) continue;
    if (f.name === "$" && v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    setPath(body, f.name, v);
  }
  return body;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Turn flat form keys ("lines.0.qty", "address.city") back into nested values for the form's defaults. */
export function unflatten(values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) setPath(out, k, v === "on" ? true : v);
  return out;
}

/** Read the API's validation errors ({ errors: [{ field: "lines.0.quantity", message }] }) into a map. */
export function fieldErrors(body: unknown): Record<string, string> {
  const errors = (body as { errors?: { field: string; message: string }[] } | null)?.errors;
  if (!Array.isArray(errors)) return {};
  return Object.fromEntries(errors.map((e) => [e.field || "_", e.message]));
}

/** Only ids made of safe characters may be put into an API path. */
export const safeId = (id: string | undefined | null) => (id && /^(?!.*\.\.)[A-Za-z0-9_.-]{1,64}$/.test(id) ? id : null);
