/**
 * Forms are described as data (which fields, which API call). One renderer draws them and
 * one server action sends them, so every form behaves the same: labels in both languages,
 * required marks, errors next to the field they belong to, and no way for the browser to
 * call an API route the form does not name.
 */
export type FieldType =
  | "text"
  | "email"
  | "tel"
  | "url"
  | "password"
  | "number" // whole number
  | "decimal" // quantity or rate with decimals
  | "money" // AED amount
  | "percent"
  | "date"
  | "datetime" // date and time, typed and shown in Dubai time
  | "textarea"
  | "select"
  | "multiselect" // several choices (checkboxes) → string[]
  | "checkbox"
  | "tags" // comma-separated → string[]
  | "lines" // repeating rows (order lines, receipt lines…)
  | "hidden" // value set by the page (e.g. the record it belongs to), not shown
  | "json" // a JSON object typed by an administrator (settings)
  | "display" // read-only text from the defaults (e.g. the product on a count sheet), not sent
  | "const"; // fixed value, not shown

export interface Field {
  /** Body key. Dots make nested objects: "address.city". "$" = the whole body (for "json"). */
  name: string;
  type: FieldType;
  /** Message key under "f" (defaults to `name`). */
  label?: string;
  required?: boolean;
  /** Static choices: enum values, shown with their "e" translation. */
  options?: readonly string[];
  /** Choices supplied by the page (e.g. brands, variants), by this key. */
  optionsFrom?: string;
  /** Sub-fields of a "lines" field. */
  fields?: Field[];
  minRows?: number;
  value?: string | number | boolean; // for "const"
  /** Take the value typed into another field (e.g. an allocation equal to the payment amount). */
  from?: string;
  /** Message key under "help". */
  help?: string;
  /** Takes the full form width. */
  wide?: boolean;
  /** Left-to-right input (emails, codes, IBANs) even on Arabic pages. */
  ltr?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
}

export interface FormSpec {
  method: "POST" | "PATCH" | "PUT";
  /** API path; ":id" is replaced with the record id given to the form. */
  path: string;
  fields: Field[];
  /** Where to go after saving (without the locale). ":id" = form id, ":rid" = id returned by the API. None = stay and show "Saved". */
  redirect?: string;
  /** Message key under "act" for the button (defaults to "save"). */
  submit?: string;
  /** Send fields left empty as null (for PATCH forms that can clear a value). */
  clearEmpty?: boolean;
}

export interface ActionSpec {
  method: "POST" | "PATCH" | "DELETE";
  path: string; // ":id" replaced
  /** Message key under "act". */
  label: string;
  /** Ask before running (message key under "confirm"). */
  confirm?: string;
  /** Small extra inputs (e.g. a reason). */
  fields?: Field[];
  tone?: "primary" | "danger" | "default";
  redirect?: string;
}

export interface FormState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  /** What was typed, sent back after a failed save so the form keeps it (React resets forms after an action). */
  values?: Record<string, string>;
}

export interface Option {
  value: string;
  label: string;
}
