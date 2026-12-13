/**
 * A requisition in full: who asked for what and when, where it stands, the estimated cost and its impact on the
 * BOQ item's material budget (what the manager reads before approving), every issue from the warehouse with
 * stock before → after and the cost posted to the project — and the actions the signed-in role may take.
 */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Ban, Check, PackageCheck, PackageOpen, Printer, X } from 'lucide-react';
import { daysBetween, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { formatAmount } from '@/core/money';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DocText,
  Drawer,
  Field,
  KeyValue,
  LinkButton,
  Modal,
  Money,
  ProgressBar,
  StatusPipeline,
  Textarea,
  useToast,
  type Column,
} from '@/core/ui';
import {
  approveAndIssueRequisition,
  approveRequisition,
  cancelRequisition,
  closeRequisition,
  errorMessage,
  bilingualText,
  reasonText,
  rejectRequisition,
  requisitionEstimate,
  requisitionStatusLabels,
  useConstruction,
  vocab,
  type RequisitionEstimate,
  type RequisitionIssue,
} from '@/sectors/construction/data';
import { useDayCount, usePermissions, useUserName } from '../hooks';
import { awaitsIssue, formatPct, formatQty, isOpenRequisition, ltr } from '../lib';
import { m } from '../messages';
import { Qty, RequisitionStatusBadge } from './bits';
import { RequisitionPreview } from './documents';
import { IssueModal } from './IssueModal';

type Dialog = 'approve' | 'reject' | 'cancel' | 'close' | 'issue' | { print: string | null } | null;
type EstimateLine = RequisitionEstimate['lines'][number];

export interface RequisitionDrawerProps {
  requisitionId: string;
  onClose: () => void;
  /** Open straight into the issue form (the storekeeper's row button). */
  startIssuing?: boolean;
}

export function RequisitionDrawer({ requisitionId, onClose, startIssuing = false }: RequisitionDrawerProps) {
  const { tr, L, lang, date, dateTime, money } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const data = useConstruction();
  const userName = useUserName();
  const dayCount = useDayCount();
  const permissions = usePermissions();
  const [dialog, setDialog] = useState<Dialog>(startIssuing ? 'issue' : null);
  const [reason, setReason] = useState('');
  const [justIssued, setJustIssued] = useState<string | null>(null);

  const requisition = data.requisitions.find((candidate) => candidate.id === requisitionId);
  const project = requisition ? data.projects.find((candidate) => candidate.id === requisition.projectId) : undefined;
  const item = requisition?.boqItemId ? data.boqItems.find((candidate) => candidate.id === requisition.boqItemId) : undefined;
  const estimate = useMemo(() => (requisition ? requisitionEstimate(data, requisition) : undefined), [data, requisition]);

  if (!requisition || !project || !estimate) {
    return (
      <Drawer open onClose={onClose} title={tr(vocab.requisition)} width="md">
        <Alert tone="warn">{tr(m.requisitionNotFound)}</Alert>
      </Drawer>
    );
  }

  const open = isOpenRequisition(requisition);
  const canIssueNow = permissions.canIssue && awaitsIssue(requisition);
  const canDecide = permissions.canApprove && requisition.status === 'submitted';
  const ownOrManager = permissions.isManager || requisition.requestedBy === permissions.employeeId;
  const canCancel = permissions.canRequisition && ownOrManager && (requisition.status === 'submitted' || requisition.status === 'approved');
  const canClose = (permissions.canRequisition || permissions.canIssue) && requisition.status === 'partially_issued';
  const closeDialog = () => setDialog(null);

  const run = (result: { ok: true } | { ok: false; error: string }, success: string) => {
    closeDialog();
    if (result.ok) toast.success(success);
    else toast.error(tr(errorMessage(result.error)));
  };

  // The manager may approve and issue in one step when the warehouse covers every line and the project is on site.
  const canApproveAndIssue = canDecide && permissions.canIssue && project.status === 'active';

  const submitApproveAndIssue = () => {
    const result = approveAndIssueRequisition(requisition.id);
    closeDialog();
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    const issue = result.value.issues.at(-1);
    if (issue) setJustIssued(issue.id);
    toast.success(tr(m.issuedToast, { number: requisition.number, amount: money(issue?.total ?? 0), code: project.code }));
  };

  const submitReject = (event: FormEvent) => {
    event.preventDefault();
    if (reason.trim() === '') return;
    run(rejectRequisition(requisition.id, reason), tr(m.rejected, { number: requisition.number }));
    setReason('');
  };

  /* ------------------------------- status -------------------------------- */
  const lateDays = open ? daysBetween(requisition.neededBy, todayISO()) : 0;
  const lastIssue = requisition.issues.at(-1);
  const pipelineCurrent = requisition.status === 'submitted' ? 'requested' : requisition.status === 'approved' ? 'approved' : 'issued';
  const shortItems = estimate.lines.filter((line) => line.shortBy > 0);
  const overrun = estimate.budget && estimate.budget.remainingAfter < 0 ? -estimate.budget.remainingAfter : 0;
  const budgetUsedPct =
    estimate.budget && estimate.budget.materialBudget > 0
      ? ((estimate.budget.materialActual + estimate.estimatedCost) / estimate.budget.materialBudget) * 100
      : 0;

  /* -------------------------------- lines -------------------------------- */
  const lineColumns: Column<EstimateLine>[] = [
    {
      key: 'material',
      header: tr(m.material),
      cell: ({ line }) => (
        <span className="flex max-w-64 min-w-40 flex-col">
          <span>{L(line)}</span>
          <Link to={path(`catalog/${line.skuId}`)} className="num w-fit text-xs text-accent-ink hover:underline">
            {line.skuCode}
          </Link>
        </span>
      ),
    },
    { key: 'requested', header: tr(m.requested), align: 'end', cell: ({ line }) => <Qty value={line.qty} unit={line.unit} /> },
    { key: 'issued', header: tr(m.issuedQty), align: 'end', cell: ({ line }) => <Qty value={line.issuedQty} /> },
    ...(open
      ? ([
          { key: 'outstanding', header: tr(m.outstandingQty), align: 'end', cell: (row) => <Qty value={row.outstanding} /> },
          {
            key: 'onHand',
            header: tr(vocab.onHand),
            align: 'end',
            cell: (row) => (
              <span className="flex flex-col gap-0.5 ltr:items-end rtl:items-start">
                <Qty value={row.onHand} />
                {row.shortBy > 0 ? (
                  <Badge tone="warn" size="sm">
                    {tr(m.shortBy, { qty: ltr(formatQty(row.shortBy)) })}
                  </Badge>
                ) : null}
              </span>
            ),
          },
          {
            key: 'cost',
            header: tr(m.estimatedCost),
            align: 'end',
            cell: (row) => (
              <span className="flex flex-col ltr:items-end rtl:items-start">
                <Money value={row.estimatedCost} plain />
                <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.atAvgCost, { amount: ltr(formatAmount(row.unitCost)) })}</span>
              </span>
            ),
            footer: <Money value={estimate.estimatedCost} plain />,
          },
        ] satisfies Column<EstimateLine>[])
      : []),
  ];

  const issueBlock = (issue: RequisitionIssue, index: number): ReactNode => {
    const columns: Column<RequisitionIssue['lines'][number]>[] = [
      {
        key: 'material',
        header: tr(m.material),
        cell: (row) => {
          const line = requisition.lines.find((candidate) => candidate.id === row.lineId);
          return (
            <span className="flex max-w-64 min-w-40 flex-col">
              <span>{line ? L(line) : row.skuId}</span>
              <span className="num self-start text-xs text-ink-2">{line?.skuCode}</span>
            </span>
          );
        },
      },
      {
        key: 'qty',
        header: tr(m.issuedQty),
        align: 'end',
        cell: (row) => <Qty value={row.qty} unit={requisition.lines.find((candidate) => candidate.id === row.lineId)?.unit} />,
      },
      {
        key: 'stock',
        header: tr(m.stockBeforeAfter),
        align: 'end',
        cell: (row) => (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="num text-ink-2">{formatQty(row.stockBefore)}</span>
            <ArrowRight className="rtl-flip size-3 shrink-0 text-ink-3" aria-label={tr(common.to)} />
            <span className="num font-medium">{formatQty(row.stockAfter)}</span>
          </span>
        ),
      },
      { key: 'unitCost', header: tr(m.unitCostAtIssue), align: 'end', cell: (row) => <Money value={row.unitCost} plain />, hideBelow: 'sm' },
      { key: 'cost', header: tr(m.costPosted), align: 'end', cell: (row) => <Money value={row.cost} plain />, footer: <Money value={issue.total} plain /> },
    ];
    return (
      <section key={issue.id} className="flex flex-col gap-2" aria-label={tr(m.issueOn, { n: index + 1, date: dateTime(issue.at) })}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">{tr(m.issueOn, { n: index + 1, date: dateTime(issue.at) })}</p>
            <p className="text-[13px] text-ink-2">{tr(m.issuedBy, { name: userName(issue.issuedBy) })}</p>
          </div>
          <Button size="sm" variant="ghost" icon={Printer} onClick={() => setDialog({ print: issue.id })}>
            {tr(m.printIssueNote)}
          </Button>
        </div>
        <DataTable caption={tr(m.issueOn, { n: index + 1, date: dateTime(issue.at) })} columns={columns} rows={issue.lines} rowKey={(row) => row.lineId} pageSize={0} dense />
        <p className="text-[13px] text-ink-2">
          {tr(m.issuePostedNote, { amount: money(issue.total), code: project.code })}
          {permissions.canSeeProjects ? (
            <>
              {' '}
              <Link to={path(`projects/${project.id}?tab=costs&source=requisition`)} className="font-medium text-accent-ink hover:underline">
                {tr(m.openJobCostLedger)}
              </Link>
            </>
          ) : null}
        </p>
      </section>
    );
  };

  const footer = (
    <>
      <Button icon={Printer} onClick={() => setDialog({ print: null })}>
        {tr(m.printRequisition)}
      </Button>
      {canCancel ? (
        <Button icon={Ban} onClick={() => setDialog('cancel')}>
          {tr(m.cancelRequisition)}
        </Button>
      ) : null}
      {canClose ? <Button onClick={() => setDialog('close')}>{tr(m.closeRequisition)}</Button> : null}
      {canDecide ? (
        <>
          <Button variant="danger" icon={X} onClick={() => setDialog('reject')}>
            {tr(m.reject)}
          </Button>
          <Button variant="primary" icon={Check} onClick={() => setDialog('approve')}>
            {tr(m.approve)}
          </Button>
        </>
      ) : null}
      {canIssueNow ? (
        <Button variant="primary" icon={PackageOpen} onClick={() => setDialog('issue')}>
          {requisition.status === 'partially_issued' ? tr(m.issueRemaining) : tr(m.issueFromWarehouse)}
        </Button>
      ) : null}
    </>
  );

  const printing = dialog !== null && typeof dialog === 'object';

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        width="xl"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {tr(vocab.requisition)} <span className="num">{requisition.number}</span>
            </span>
            <RequisitionStatusBadge status={requisition.status} />
          </span>
        }
        footer={footer}
      >
        <div className="flex flex-col gap-5">
          {justIssued && lastIssue?.id === justIssued ? (
            <Alert
              tone="good"
              icon={PackageCheck}
              title={tr(m.justIssuedTitle)}
              action={
                permissions.canSeeProjects ? (
                  <LinkButton to={path(`projects/${project.id}?tab=costs&source=requisition`)} size="sm">
                    {tr(m.openJobCostLedger)}
                  </LinkButton>
                ) : undefined
              }
            >
              {tr(m.issuePostedNote, { amount: money(lastIssue.total), code: project.code })}
            </Alert>
          ) : null}
          {requisition.status === 'rejected' ? (
            <Alert tone="bad" title={tr(m.rejectedBy, { name: userName(requisition.decidedBy) })}>
              <bdi>{reasonText(requisition, 'rejectionReason', lang)}</bdi>
            </Alert>
          ) : null}
          {requisition.status === 'cancelled' ? <Alert tone="neutral" icon={Ban} title={tr(m.cancelledTitle)} /> : null}
          {awaitsIssue(requisition) && project.status !== 'active' ? <Alert tone="warn">{tr(m.projectNotOnSite)}</Alert> : null}

          {requisition.status === 'rejected' || requisition.status === 'cancelled' ? null : (
            <StatusPipeline
              size="sm"
              label={tr(m.flowLabel)}
              current={pipelineCurrent}
              tone={requisition.status === 'issued' ? 'good' : 'accent'}
              steps={[
                { id: 'requested', label: tr(m.stepRequested), caption: dateTime(requisition.requestedAt) },
                { id: 'approved', label: tr(m.stepApproved), caption: requisition.status === 'submitted' ? undefined : dateTime(requisition.decidedAt) },
                {
                  id: 'issued',
                  label: requisition.status === 'partially_issued' ? tr(requisitionStatusLabels.partially_issued) : tr(m.stepIssued),
                  caption: lastIssue ? dateTime(lastIssue.at) : undefined,
                },
              ]}
            />
          )}

          <KeyValue
            columns={2}
            items={[
              {
                label: tr(vocab.project),
                // The storekeeper's role cannot open project files, so the project is plain text there.
                value: permissions.canSeeProjects ? (
                  <Link to={path(`projects/${project.id}`)} className="text-accent-ink hover:underline">
                    <span className="num">{project.code}</span> {L(project)}
                  </Link>
                ) : (
                  <span>
                    <span className="num">{project.code}</span> {L(project)}
                  </span>
                ),
              },
              {
                label: tr(vocab.boqItem),
                value: item ? (
                  <span>
                    <span className="num">{item.code}</span> {L(item, 'description')}
                  </span>
                ) : (
                  <span className="font-normal text-ink-2">{tr(m.noBoqItem)}</span>
                ),
              },
              {
                label: tr(m.requestedBy),
                value: (
                  <span>
                    {userName(requisition.requestedBy)}{' '}
                    <span className="tabular ms-1 font-normal text-ink-2">{date(requisition.date, 'short')}</span>
                  </span>
                ),
              },
              {
                label: tr(vocab.neededBy),
                value: (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span className="tabular">{date(requisition.neededBy)}</span>
                    {lateDays > 0 ? (
                      <Badge tone="bad" size="sm">
                        {lateDays === 1 ? tr(m.neededLateOne) : tr(m.neededLate, { days: dayCount(lateDays) })}
                      </Badge>
                    ) : open && lateDays === 0 ? (
                      <Badge tone="warn" size="sm">
                        {tr(m.neededToday)}
                      </Badge>
                    ) : null}
                  </span>
                ),
              },
              ...(requisition.decidedBy && requisition.status !== 'rejected'
                ? [{ label: tr(m.approvedBy), value: userName(requisition.decidedBy) }]
                : []),
              ...(requisition.note ? [{ label: tr(common.notes), value: <span className="font-normal" dir="auto">{bilingualText(requisition, 'note', lang)}</span> }] : []),
            ]}
          />

          {open && shortItems.length > 0 ? (
            <Alert tone="warn" title={tr(m.warehouseShortTitle)}>
              {tr(m.warehouseShortBody, { items: shortItems.map((line) => line.line.skuCode).join(', ') })}
            </Alert>
          ) : null}

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">{tr(m.materials)}</h3>
            <DataTable caption={tr(m.materials)} columns={lineColumns} rows={estimate.lines} rowKey={({ line }) => line.id} pageSize={0} dense />
          </section>

          {requisition.status === 'rejected' || requisition.status === 'cancelled' ? null : (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-ink">{tr(m.costImpact)}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-line px-4 py-1">
                  <KeyValue
                    columns={1}
                    dense
                    items={[
                      ...(open ? [{ label: tr(m.costStillToIssue), value: <Money value={estimate.estimatedCost} /> }] : []),
                      { label: tr(m.costIssued), value: <Money value={estimate.issuedCost} /> },
                      { label: tr(m.costTotal), value: <Money value={estimate.totalCost} strong /> },
                    ]}
                  />
                </div>
                {estimate.budget ? (
                  <div className="rounded-lg border border-line px-4 py-3">
                    <ProgressBar
                      size="sm"
                      value={budgetUsedPct}
                      tone={overrun > 0 ? 'bad' : budgetUsedPct >= 90 ? 'warn' : 'accent'}
                      label={`${tr(m.materialBudget, { code: estimate.budget.item.code })} ${formatPct(budgetUsedPct)}`}
                    />
                    <KeyValue
                      className="mt-1"
                      columns={1}
                      dense
                      items={[
                        { label: tr(m.budgetMaterialLabel), value: <Money value={estimate.budget.materialBudget} /> },
                        { label: tr(m.materialSpent), value: <Money value={estimate.budget.materialActual} /> },
                        ...(open
                          ? [
                              { label: tr(m.budgetRemaining), value: <Money value={estimate.budget.remaining} /> },
                              { label: tr(m.budgetAfter), value: <Money value={estimate.budget.remainingAfter} strong /> },
                            ]
                          : [{ label: tr(m.budgetRemaining), value: <Money value={estimate.budget.remaining} strong /> }]),
                      ]}
                    />
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-line px-4 py-3 text-[13px] text-ink-2">{tr(m.noBoqLinked)}</div>
                )}
              </div>
              {open && estimate.budget && overrun > 0 ? (
                <Alert tone="warn">{tr(m.budgetOverrun, { code: estimate.budget.item.code, amount: money(overrun) })}</Alert>
              ) : null}
            </section>
          )}

          {requisition.status === 'rejected' || requisition.status === 'cancelled' ? null : (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{tr(m.issuesFromWarehouse)}</h3>
              {requisition.issues.length === 0 ? (
                <p className="text-sm text-ink-2">{tr(m.noIssuesYet)}</p>
              ) : (
                [...requisition.issues].map((issue, index) => ({ issue, index })).reverse().map(({ issue, index }) => issueBlock(issue, index))
              )}
            </section>
          )}
        </div>
      </Drawer>

      <Modal
        open={dialog === 'approve'}
        onClose={closeDialog}
        size="md"
        title={tr(m.approveTitle, { number: requisition.number })}
        footer={
          <>
            <Button onClick={closeDialog}>{tr(common.cancel)}</Button>
            <Button
              variant={canApproveAndIssue && shortItems.length === 0 ? 'secondary' : 'primary'}
              icon={Check}
              onClick={() => run(approveRequisition(requisition.id), tr(m.approved, { number: requisition.number }))}
              data-testid="requisition-approve-confirm"
            >
              {canApproveAndIssue && shortItems.length === 0 ? tr(m.approveOnly) : tr(m.approve)}
            </Button>
            {canApproveAndIssue && shortItems.length === 0 ? (
              <Button variant="primary" icon={PackageCheck} onClick={submitApproveAndIssue} data-testid="requisition-approve-issue">
                {tr(m.approveAndIssue)}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm text-ink-2">
          <p>
            <DocText text={tr(m.approveCost, { code: project.code, amount: money(estimate.estimatedCost) })} />
          </p>
          {estimate.budget && overrun > 0 ? (
            <p className="font-medium text-warn">{tr(m.approveBodyOverrun, { item: estimate.budget.item.code, amount: money(overrun) })}</p>
          ) : null}
          {canApproveAndIssue && shortItems.length === 0 ? (
            <p data-testid="requisition-approve-note">
              <DocText text={tr(m.approveIssueChoice, { code: project.code })} />
            </p>
          ) : (
            <p data-testid="requisition-approve-note">{tr(m.approveStockNote)}</p>
          )}
          {shortItems.length > 0 ? (
            <Alert tone="warn">{tr(m.approveShortNote, { items: shortItems.map((line) => line.line.skuCode).join(lang === 'ar' ? '، ' : ', ') })}</Alert>
          ) : null}
        </div>
      </Modal>
      <ConfirmDialog
        open={dialog === 'cancel'}
        tone="danger"
        title={tr(m.cancelTitle, { number: requisition.number })}
        message={tr(m.cancelBody)}
        confirmLabel={tr(m.cancelRequisition)}
        cancelLabel={tr(m.keepRequisition)}
        onCancel={closeDialog}
        onConfirm={() => run(cancelRequisition(requisition.id), tr(m.cancelled, { number: requisition.number }))}
      />
      <ConfirmDialog
        open={dialog === 'close'}
        tone="danger"
        title={tr(m.closeTitle, { number: requisition.number })}
        message={tr(m.closeBody)}
        confirmLabel={tr(m.closeConfirm)}
        cancelLabel={tr(m.keepRequisition)}
        onCancel={closeDialog}
        onConfirm={() => run(closeRequisition(requisition.id), tr(m.closed, { number: requisition.number }))}
      />
      <Modal
        open={dialog === 'reject'}
        onClose={closeDialog}
        size="md"
        title={tr(m.rejectTitle, { number: requisition.number })}
        description={tr(m.rejectBody)}
        footer={
          <>
            <Button onClick={closeDialog}>{tr(common.cancel)}</Button>
            <Button type="submit" form="requisition-reject-form" variant="danger" disabled={reason.trim() === ''}>
              {tr(m.rejectConfirm)}
            </Button>
          </>
        }
      >
        <form id="requisition-reject-form" onSubmit={submitReject} noValidate>
          <Field label={tr(m.rejectReason)} required>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} dir="auto" />
          </Field>
        </form>
      </Modal>
      {dialog === 'issue' && awaitsIssue(requisition) ? (
        <IssueModal requisition={requisition} project={project} onClose={closeDialog} onIssued={setJustIssued} />
      ) : null}
      {printing ? (
        <RequisitionPreview
          requisition={requisition}
          project={project}
          item={item}
          issueId={(dialog as { print: string | null }).print ?? undefined}
          onClose={closeDialog}
        />
      ) : null}
    </>
  );
}
