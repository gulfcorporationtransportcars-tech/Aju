import { describe, expect, it } from "vitest";
import { buildBody, fieldErrors, safeId, unflatten } from "@/lib/forms/body";
import { ACTIONS, FORMS } from "@/lib/forms/registry";
import type { ActionSpec, Field, FormSpec } from "@/lib/forms/types";

const data = (o: Record<string, string>) => new Map(Object.entries(o));

describe("building the request body from a form", () => {
  const fields: Field[] = [
    { name: "direction", type: "const", value: "RECEIVED" },
    { name: "customerId", type: "hidden" },
    { name: "amount", type: "money", required: true },
    { name: "allocations.0.amount", type: "hidden", from: "amount" },
    { name: "allocations.0.invoiceId", type: "hidden" },
    { name: "autoAllocate", type: "checkbox" },
    { name: "days", type: "number" },
    { name: "rate", type: "percent" },
    { name: "brands", type: "tags" },
    { name: "note", type: "text" },
    { name: "label", type: "display" },
  ];

  it("converts types, copies linked values and leaves empty fields out", () => {
    const body = buildBody(fields, data({ customerId: "c1", amount: "3,276.00", "allocations.0.invoiceId": "i1", autoAllocate: "on", days: "30", rate: "7.5", brands: "Amouage, Xerjoff ,", note: "", label: "ignored" }));
    expect(body).toEqual({ direction: "RECEIVED", customerId: "c1", amount: "3276.00", allocations: [{ amount: "3276.00", invoiceId: "i1" }], autoAllocate: true, days: 30, rate: 7.5, brands: ["Amouage", "Xerjoff"] });
  });

  it("only sends the fields the form declares (extra posted keys are ignored)", () => {
    const body = buildBody([{ name: "name", type: "text" }], data({ name: "X", roleKey: "SUPER_ADMIN", __form: "userEdit" }));
    expect(body).toEqual({ name: "X" });
  });

  it("keeps filled line rows in order and drops empty ones, even with gaps and page-set values", () => {
    const lines: Field[] = [{ name: "lines", type: "lines", fields: [{ name: "lineId", type: "hidden" }, { name: "variantId", type: "select" }, { name: "quantity", type: "number" }] }];
    const body = buildBody(lines, data({ "lines.0.lineId": "a", "lines.0.variantId": "v1", "lines.0.quantity": "2", "lines.3.lineId": "b", "lines.3.quantity": "", "lines.5.variantId": "v3", "lines.5.quantity": "1" }));
    expect(body.lines).toEqual([{ lineId: "a", variantId: "v1", quantity: 2 }, { variantId: "v3", quantity: 1 }]);
  });

  it("can send a JSON object as the whole body (settings)", () => {
    expect(buildBody([{ name: "$", type: "json" }], data({ $: '{"employerMolId":"1000000123456"}' }))).toEqual({ employerMolId: "1000000123456" });
  });

  it("can send null for cleared fields when a form asks for it", () => {
    expect(buildBody([{ name: "notes", type: "text" }], data({ notes: "" }), true)).toEqual({ notes: null });
  });
});

describe("form helpers", () => {
  it("puts typed values back into nested defaults after a failed save", () => {
    expect(unflatten({ amount: "10", "lines.0.qty": "2", "lines.1.qty": "3", isActive: "on" })).toEqual({ amount: "10", lines: [{ qty: "2" }, { qty: "3" }], isActive: true });
  });

  it("maps API validation errors to field names", () => {
    expect(fieldErrors({ errors: [{ field: "lines.0.quantity", message: "Required" }, { field: "", message: "End must be after start" }] })).toEqual({ "lines.0.quantity": "Required", _: "End must be after start" });
    expect(fieldErrors({ message: "Conflict" })).toEqual({});
  });

  it("only lets safe ids into API paths", () => {
    expect(safeId("cmx7g70xq005i7dtfbvdq9fiw")).toBe("cmx7g70xq005i7dtfbvdq9fiw");
    expect(safeId("2026-11")).toBe("2026-11");
    expect(safeId("hr.wps")).toBe("hr.wps");
    expect(safeId("../users")).toBeNull();
    expect(safeId("..")).toBeNull();
    expect(safeId("a/b")).toBeNull();
    expect(safeId("a?b=1")).toBeNull();
    expect(safeId("")).toBeNull();
  });
});

describe("the form registry", () => {
  const forms = Object.entries(FORMS as Record<string, FormSpec>);
  const actions = Object.entries(ACTIONS as Record<string, ActionSpec>);

  it("only calls API paths under the API root, with at most one record id", () => {
    for (const [key, spec] of [...forms, ...actions]) {
      expect(spec.path, key).toMatch(/^\/[a-z0-9/:._-]+$/);
      expect((spec.path.match(/:id/g) ?? []).length, key).toBeLessThanOrEqual(1);
    }
  });

  it("redirects only to pages inside the panel", () => {
    for (const [key, spec] of [...forms, ...actions]) if (spec.redirect) expect(spec.redirect, key).toMatch(/^\/[a-z]/);
  });

  it("never lets a form set its own role or user type freely", () => {
    const userCreate = (FORMS as Record<string, FormSpec>).userCreate;
    expect(userCreate.fields.find((f) => f.name === "type")).toMatchObject({ type: "const", value: "STAFF" });
  });
});

describe("date and time fields", () => {
  it("sends a typed time as Dubai time", () => {
    expect(buildBody([{ name: "scheduledAt", type: "datetime" }], data({ scheduledAt: "2026-12-10T14:00" }))).toEqual({ scheduledAt: "2026-12-10T14:00:00+04:00" });
  });
});

describe("multi-choice fields", () => {
  it("sends ticked values as a list, and an empty list when nothing is ticked", () => {
    expect(buildBody([{ name: "brandIds", type: "multiselect" }], data({ brandIds: "b1\u001fb2" }))).toEqual({ brandIds: ["b1", "b2"] });
    expect(buildBody([{ name: "brandIds", type: "multiselect" }], data({}))).toEqual({ brandIds: [] });
  });
});
