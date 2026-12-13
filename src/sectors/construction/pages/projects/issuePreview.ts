/**
 * What issuing a requisition from the warehouse would do, before it is done (pure).
 *
 * Mirrors the data layer's `issueRequisition` rule line by line — the same quantity rounding (`roundQty`), the
 * same stock test (`coversStock`) and the same costing (quantity × moving-average cost, rounded to the baisa) —
 * so the issue form shows, to the baisa, what the store will post. Role and status are not checked here; the
 * action re-checks everything when the storekeeper confirms.
 */
import { roundBaisa } from '@/core/money';
import type { Baisa } from '@/core/types';
import {
  coversStock,
  roundQty,
  type ConstructionData,
  type InsufficientStockError,
  type Requisition,
  type RequisitionLine,
  type Sku,
} from '@/sectors/construction/data';

export type IssueLineError = 'invalid_lines' | 'exceeds_requested' | InsufficientStockError;

export interface IssuePreviewLine {
  line: RequisitionLine;
  sku?: Sku;
  /** Approved balance still to issue, base units. */
  outstanding: number;
  /** Warehouse stock on hand before the issue, base units. */
  onHand: number;
  /** Base units this issue takes from the line (0 = the line is left out). */
  qty: number;
  /** Stock on hand after the issue. */
  stockAfter: number;
  /** Moving-average cost per base unit, and the cost the line posts to the project. */
  unitCost: Baisa;
  cost: Baisa;
  /** Why `issueRequisition` would refuse this line. */
  error?: IssueLineError;
}

export interface IssuePreview {
  lines: IssuePreviewLine[];
  /** Cost the issue posts to the project's job cost — at average cost, no VAT. */
  total: Baisa;
  /** Lines the issue takes something from. */
  lineCount: number;
  /** Everything outstanding is issued: the requisition becomes `issued` rather than `partially_issued`. */
  complete: boolean;
  /** First refusal `issueRequisition` would give for these quantities. */
  error?: IssueLineError | 'nothing_to_issue';
}

const TOLERANCE = 1e-6;

/**
 * Preview `issueRequisition(requisition.id, quantities)`. `quantities` omitted = everything outstanding, exactly
 * like the action; a line that is not listed is left out of the issue.
 */
export function previewIssue(
  data: Pick<ConstructionData, 'skus'>,
  requisition: Pick<Requisition, 'lines'>,
  quantities?: readonly { lineId: string; qty: number }[],
): IssuePreview {
  const skus = new Map(data.skus.map((sku) => [sku.id, sku]));
  const asked = new Map<string, number>();
  let error: IssuePreview['error'];
  if (quantities !== undefined) {
    for (const input of quantities) {
      const known = requisition.lines.some((line) => line.id === input.lineId);
      const usable = known && !asked.has(input.lineId) && Number.isFinite(input.qty) && roundQty(input.qty) > 0;
      if (!usable) error ??= 'invalid_lines';
      if (known && !asked.has(input.lineId)) asked.set(input.lineId, input.qty);
    }
  }

  let total = 0;
  let lineCount = 0;
  let complete = true;
  const lines = requisition.lines.map((line): IssuePreviewLine => {
    const sku = skus.get(line.skuId);
    const outstanding = Math.max(0, roundQty(line.qty - line.issuedQty));
    const onHand = sku?.stockQty ?? 0;
    const unitCost = sku?.avgCost ?? 0;
    const input = quantities === undefined ? (outstanding > 0 ? outstanding : undefined) : asked.get(line.id);
    let qty = 0;
    let lineError: IssueLineError | undefined;
    if (input !== undefined) {
      if (!Number.isFinite(input) || roundQty(input) <= 0) lineError = 'invalid_lines';
      else {
        qty = roundQty(input);
        if (qty > outstanding + TOLERANCE) {
          lineError = 'exceeds_requested';
          error ??= 'exceeds_requested';
        }
      }
    }
    if (qty > 0) lineCount += 1;
    if (outstanding - qty > TOLERANCE) complete = false;
    const cost = roundBaisa(qty * unitCost);
    total += cost;
    return { line, ...(sku ? { sku } : {}), outstanding, onHand, qty, stockAfter: roundQty(onHand - qty), unitCost, cost, ...(lineError ? { error: lineError } : {}) };
  });

  if (!error && lineCount === 0) error = 'nothing_to_issue';

  // Stock is tested last and per SKU, the way the action does it.
  const needs = new Map<string, number>();
  for (const row of lines) if (row.qty > 0) needs.set(row.line.skuId, roundQty((needs.get(row.line.skuId) ?? 0) + row.qty));
  for (const row of lines) {
    if (row.qty <= 0 || row.error) continue;
    if (coversStock(row.onHand, needs.get(row.line.skuId) ?? 0)) continue;
    const shortfall: InsufficientStockError = `insufficient_stock:${row.sku?.code ?? row.line.skuId}`;
    row.error = shortfall;
    error ??= shortfall;
  }

  return { lines, total, lineCount, complete, ...(error ? { error } : {}) };
}
