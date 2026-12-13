/**
 * One variation order in full: what changes, who proposed and decided it, its effect on the contract value,
 * its completion and the certificates that billed it — with the actions the signed-in role may take.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, CircleMinus, CirclePlus, CircleX, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Alert, Badge, Button, DataTable, Drawer, KeyValue, Money, ProgressBar, type Column } from '@/core/ui';
import { isCertified, reasonText, useConstruction, vocab, type Ipc, type IpcVariation, type Project, type VariationOrder } from '@/sectors/construction/data';
import { useUserName, type BillingPermissions } from '../hooks';
import { formatPct } from '../lib';
import { m } from '../messages';
import { IpcStatusBadge, Pct, SignedAmount, VariationStatusBadge } from './bits';
import { revisedIfApproved, revisedWithout } from './VariationDialogs';

interface BilledRow {
  ipc: Ipc;
  entry: IpcVariation;
}

export interface VariationDrawerProps {
  variation: VariationOrder | null;
  project: Project | undefined;
  /** Amount × completion %, as the data layer bills it (`previewIpc(...).variations`). */
  valueDone: number | undefined;
  permissions: BillingPermissions;
  onClose: () => void;
  onApprove: (variation: VariationOrder) => void;
  onReject: (variation: VariationOrder) => void;
  onCompletion: (variation: VariationOrder) => void;
}

export function VariationDrawer({ variation, project, valueDone, permissions, onClose, onApprove, onReject, onCompletion }: VariationDrawerProps) {
  const { tr, L, date, lang } = useI18n();
  const { path } = useWorkspace();
  const userName = useUserName();
  const ipcs = useConstruction((state) => state.ipcs);
  const variations = useConstruction((state) => state.variations);

  const billed = useMemo<BilledRow[]>(() => {
    if (!variation) return [];
    const rows: BilledRow[] = [];
    for (const ipc of ipcs) {
      if (ipc.projectId !== variation.projectId) continue;
      const entry = ipc.variations.find((candidate) => candidate.variationId === variation.id);
      if (entry) rows.push({ ipc, entry });
    }
    return rows.sort((a, b) => a.ipc.seq - b.ipc.seq);
  }, [ipcs, variation]);

  if (!variation || !project) return null;

  const other = lang === 'ar' ? variation.description_en : variation.description_ar;
  const withIt = revisedIfApproved({ variations }, project, variation);
  const withoutIt = revisedWithout({ variations }, project, variation.id);

  const billedColumns: Column<BilledRow>[] = [
    {
      key: 'ipc',
      header: tr(m.colCertificate),
      cell: ({ ipc }) => (
        <span className="flex flex-col items-start gap-1">
          <Link to={path(`ipcs/${ipc.id}`)} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
            {ipc.number}
          </Link>
          {isCertified(ipc) ? null : <IpcStatusBadge status={ipc.status} size="sm" />}
        </span>
      ),
    },
    { key: 'completion', header: tr(m.colCompletion), align: 'end', cell: ({ entry }) => <Pct value={entry.completionPct} /> },
    { key: 'value', header: tr(m.colValueDone), align: 'end', cell: ({ entry }) => <SignedAmount value={entry.value} strong /> },
  ];

  const canDecide = permissions.canApprove && variation.status === 'proposed';
  const canProgress = permissions.canPropose && variation.status === 'approved';

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={tr(m.variationDetails, { number: variation.number })}
      description={`${L(project)} (${project.code})`}
      footer={
        canDecide || canProgress ? (
          <>
            {canDecide ? (
              <>
                <Button variant="danger" icon={CircleX} onClick={() => onReject(variation)} data-testid="variation-reject">
                  {tr(common.reject)}
                </Button>
                <Button variant="primary" icon={CircleCheck} onClick={() => onApprove(variation)} data-testid="variation-approve">
                  {tr(common.approve)}
                </Button>
              </>
            ) : null}
            {canProgress ? (
              <Button variant="primary" icon={SlidersHorizontal} onClick={() => onCompletion(variation)} data-testid="variation-completion">
                {tr(m.setCompletion)}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <VariationStatusBadge status={variation.status} />
          <Badge icon={variation.amount < 0 ? CircleMinus : CirclePlus}>{tr(variation.amount < 0 ? m.omission : m.addition)}</Badge>
          <SignedAmount value={variation.amount} currency strong className="ms-auto text-lg text-ink" />
        </div>

        <div>
          <p className="text-sm text-ink">{L(variation, 'description')}</p>
          {other ? (
            <p className="mt-1 text-[13px] text-ink-2" dir="auto" lang={lang === 'ar' ? 'en' : 'ar'}>
              {other}
            </p>
          ) : null}
        </div>

        {variation.status === 'proposed' && !permissions.canApprove ? <Alert tone="info">{tr(m.managerDecides)}</Alert> : null}
        {variation.status === 'rejected' && variation.rejectionReason ? (
          <Alert tone="bad" title={tr(m.rejectionReason)}>
            <bdi>{reasonText(variation, 'rejectionReason', lang)}</bdi>
          </Alert>
        ) : null}

        <KeyValue
          columns={2}
          items={[
            {
              label: tr(vocab.project),
              value: (
                <Link to={path(`projects/${project.id}`)} className="text-accent-ink hover:underline">
                  {L(project)}
                </Link>
              ),
            },
            { label: tr(vocab.client), value: L(project, 'clientName') },
            { label: tr(m.proposedBy), value: userName(variation.proposedBy) },
            { label: tr(m.proposedOn), value: <span className="tabular">{date(variation.proposedDate)}</span> },
            ...(variation.decidedDate
              ? [
                  { label: tr(m.decidedBy), value: userName(variation.decidedBy) },
                  { label: tr(m.decidedOn), value: <span className="tabular">{date(variation.decidedDate)}</span> },
                ]
              : []),
          ]}
        />

        {variation.status !== 'rejected' ? (
          <section>
            <h3 className="mb-1 text-[13px] font-semibold text-ink">{tr(m.contractImpact)}</h3>
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(m.originalContract), value: <Money value={project.contractValue} plain /> },
                { label: tr(m.revisedWithout), value: <Money value={withoutIt} plain /> },
                { label: tr(m.revisedWith), value: <Money value={withIt} plain strong /> },
              ]}
            />
          </section>
        ) : null}

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink">{tr(m.billingHistory)}</h3>
          {variation.status === 'approved' ? (
            <div className="flex flex-col gap-3">
              <div className="rounded-lg border border-line p-3">
                <ProgressBar value={variation.completionPct} label={tr(m.colCompletion)} showValue />
                <p className="mt-2 flex items-baseline justify-between gap-3 text-sm text-ink-2">
                  <span>{tr(m.colBillable)}</span>
                  {valueDone !== undefined ? <SignedAmount value={valueDone} currency strong className="text-ink" /> : <span>{formatPct(variation.completionPct)}</span>}
                </p>
              </div>
              {billed.length > 0 ? (
                <DataTable dense caption={tr(m.billingHistory)} columns={billedColumns} rows={billed} rowKey={({ ipc }) => ipc.id} pageSize={0} />
              ) : (
                <p className="text-sm text-ink-2">{tr(m.notBilledYet)}</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink-2">{tr(variation.status === 'proposed' ? m.billedOnceApproved : m.notBilledYet)}</p>
          )}
        </section>
      </div>
    </Drawer>
  );
}
