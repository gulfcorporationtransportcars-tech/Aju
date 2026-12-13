/**
 * Issue an approved requisition from the warehouse: confirm the quantity of each line (at most the approved
 * balance and what is on hand; partial issue allowed) and see the stock after and the cost that will be posted
 * to the project before confirming.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, DataTable, Modal, Money, NumberInput, useToast, type Column } from '@/core/ui';
import {
  errorMessage,
  insufficientStockSku,
  issueRequisition,
  previewRequisitionIssue,
  unitLabels,
  useConstruction,
  type Project,
  type Requisition,
  type RequisitionIssuePreviewLine,
} from '@/sectors/construction/data';
import { formatQty, ltr } from '../lib';
import { m } from '../messages';
import { Qty } from './bits';

export interface IssueModalProps {
  requisition: Requisition;
  project: Project;
  onClose: () => void;
  /** Called with the id of the issue that was recorded. */
  onIssued?: (issueId: string) => void;
}

export function IssueModal({ requisition, project, onClose, onIssued }: IssueModalProps) {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const data = useConstruction();
  const [failure, setFailure] = useState<string | null>(null);

  // Start from what can actually leave the warehouse: the approved balance, limited to what is on hand.
  const [draft, setDraft] = useState<Record<string, number | null>>(() => {
    const full = previewRequisitionIssue(data, requisition);
    return Object.fromEntries(full.lines.filter((line) => line.outstanding > 0).map((line) => [line.line.id, Math.min(line.outstanding, Math.max(0, line.onHand)) || null]));
  });

  const quantities = useMemo(
    () =>
      Object.entries(draft)
        .filter((entry): entry is [string, number] => entry[1] !== null && entry[1] > 0)
        .map(([lineId, qty]) => ({ lineId, qty })),
    [draft],
  );
  const preview = useMemo(() => previewRequisitionIssue(data, requisition, quantities), [data, requisition, quantities]);
  const rows = preview.lines.filter((line) => line.outstanding > 0);
  const onSite = project.status === 'active';

  const set = (lineId: string, qty: number | null) => {
    setDraft((current) => ({ ...current, [lineId]: qty }));
    setFailure(null);
  };
  const fillAvailable = () => {
    setDraft(Object.fromEntries(rows.map((line) => [line.line.id, Math.min(line.outstanding, Math.max(0, line.onHand)) || null])));
    setFailure(null);
  };
  const clear = () => {
    setDraft(Object.fromEntries(rows.map((line) => [line.line.id, null])));
    setFailure(null);
  };

  const lineError = (line: RequisitionIssuePreviewLine): string | undefined => {
    if (!line.error) return undefined;
    if (line.error === 'exceeds_requested') return tr(m.errExceedsBalance, { qty: ltr(formatQty(line.outstanding)) });
    if (insufficientStockSku(line.error) !== undefined) return tr(m.errExceedsOnHand, { qty: ltr(formatQty(line.onHand)) });
    return tr(errorMessage(line.error));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (preview.error || !onSite) return;
    const result = issueRequisition(requisition.id, quantities);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    const issue = result.value.issues.at(-1);
    toast.success(
      tr(result.value.status === 'issued' ? m.issuedToast : m.issuedPartialToast, {
        number: requisition.number,
        amount: money(issue?.total ?? preview.total),
        code: project.code,
      }),
    );
    onClose();
    if (issue) onIssued?.(issue.id);
  };

  const columns: Column<RequisitionIssuePreviewLine>[] = [
    {
      key: 'material',
      header: tr(m.material),
      cell: (line) => (
        <span className="flex max-w-72 min-w-36 flex-col sm:min-w-44">
          <span>{L(line.line)}</span>
          <span className="num self-start text-xs text-ink-2">{line.line.skuCode}</span>
          {/* On a phone the balance and stock columns are folded in here, so the quantity field stays in view. */}
          <span className="mt-1 text-xs text-ink-2 sm:hidden">
            {tr(m.balanceOnRequisition)} <Qty value={line.outstanding} unit={line.line.unit} className="text-ink" />
            <br />
            {tr(m.stockBefore)} <Qty value={line.onHand} className={line.onHand < line.outstanding ? 'font-medium text-warn' : 'text-ink'} />
          </span>
        </span>
      ),
    },
    { key: 'balance', header: tr(m.balanceOnRequisition), align: 'end', cell: (line) => <Qty value={line.outstanding} unit={line.line.unit} />, hideBelow: 'sm' },
    {
      key: 'onHand',
      header: tr(m.stockBefore),
      align: 'end',
      cell: (line) => <Qty value={line.onHand} className={line.onHand < line.outstanding ? 'font-medium text-warn' : undefined} />,
      hideBelow: 'sm',
    },
    {
      key: 'qty',
      header: tr(m.toIssueNow),
      cell: (line) => {
        const error = lineError(line);
        return (
          <span className="flex w-36 flex-col gap-1">
            <NumberInput
              value={draft[line.line.id] ?? null}
              onChange={(value) => set(line.line.id, value)}
              min={0}
              decimals={3}
              suffix={tr(unitLabels[line.line.unit])}
              invalid={Boolean(error)}
              aria-label={tr(m.issueQtyOf, { code: line.line.skuCode })}
            />
            {error ? <span className="text-xs font-medium whitespace-normal text-bad">{error}</span> : null}
          </span>
        );
      },
    },
    { key: 'after', header: tr(m.stockAfterIssue), align: 'end', cell: (line) => (line.qty > 0 && !line.error ? <Qty value={line.stockAfter} /> : <span className="text-ink-3">—</span>) },
    {
      key: 'cost',
      header: tr(m.lineCost),
      align: 'end',
      cell: (line) => <Money value={line.cost} plain />,
      footer: <Money value={preview.total} plain />,
    },
  ];

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={tr(m.issueTitle, { number: requisition.number })}
      description={tr(m.issueIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={Boolean(preview.error) || !onSite}>
            {tr(m.confirmIssue)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        {onSite ? null : <Alert tone="warn">{tr(m.projectNotOnSite)}</Alert>}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={fillAvailable}>
            {tr(m.issueAllAvailable)}
          </Button>
          <Button size="sm" variant="ghost" onClick={clear}>
            {tr(m.clearQuantities)}
          </Button>
        </div>
        <DataTable caption={tr(m.issueTitle, { number: requisition.number })} columns={columns} rows={rows} rowKey={(line) => line.line.id} pageSize={0} dense />
        {preview.error === 'nothing_to_issue' ? (
          <Alert tone="info">{tr(m.issueNothing)}</Alert>
        ) : preview.error ? null : (
          <Alert tone="info">
            <p>
              <span className="num font-medium text-ink">{project.code}</span> <span className="text-ink">{L(project)}</span>
            </p>
            <p className="mt-1">{tr(m.issueSummary, { amount: money(preview.total), code: project.code })}</p>
            {preview.complete ? null : <p className="mt-1 font-medium text-ink">{tr(m.partialIssueNote)}</p>}
          </Alert>
        )}
      </form>
    </Modal>
  );
}
