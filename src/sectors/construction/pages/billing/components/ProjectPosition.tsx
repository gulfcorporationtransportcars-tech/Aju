/**
 * Where one project stands with its client: the contract sum, the advance payment, the retention and what the
 * next certificate would bring. Shown above the certificates register when a project is selected. All figures are
 * the data layer's (`projectSummary`, `retentionLedger`, `previewIpc`, `percentOfContract`).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { FilePlus2, HandCoins, ListChecks, Vault } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useVat } from '@/core/settings';
import { Badge, Button, KeyValue, LinkButton, Money, Panel, ProgressBar } from '@/core/ui';
import {
  percentOfContract,
  previewIpc,
  projectStatusLabels,
  projectSummary,
  retentionLedger,
  useConstruction,
  vocab,
  type Project,
} from '@/sectors/construction/data';
import { formatPct, isBillable, isOpenIpc } from '../lib';
import { m } from '../messages';
import { SignedAmount } from './bits';
import { AdvanceDialog } from './ReceiptDialog';

function Block({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2 bg-surface p-4">
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      {children}
      {footer ? <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">{footer}</div> : null}
    </section>
  );
}

export interface ProjectPositionProps {
  project: Project;
  canBill: boolean;
  /** Opens the new-certificate dialog for this project. */
  onDraft: () => void;
}

export function ProjectPosition({ project, canBill, onDraft }: ProjectPositionProps) {
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const vat = useVat();
  const data = useConstruction();
  const [advanceOpen, setAdvanceOpen] = useState(false);

  const summary = useMemo(() => projectSummary(data, project), [data, project]);
  const ledger = useMemo(() => retentionLedger(data, project), [data, project]);
  const preview = useMemo(() => previewIpc(data, project.id, vat.ratePct), [data, project.id, vat.ratePct]);
  const openIpc = data.ipcs.find((ipc) => ipc.projectId === project.id && isOpenIpc(ipc));
  if (!summary || !ledger) return null;

  const entitlement = percentOfContract(project);
  const billable = isBillable(project);
  const readyGross = preview && preview.thisGross > 0 ? preview : undefined;

  return (
    <Panel
      title={tr(m.positionTitle)}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{L(project)}</span>
          <span className="num">{project.code}</span>
          <Badge size="sm" icon={false}>
            {tr(projectStatusLabels[project.status])}
          </Badge>
        </span>
      }
      padding="none"
      actions={
        <LinkButton to={path(`projects/${project.id}`)} size="sm">
          {tr(m.openProject)}
        </LinkButton>
      }
    >
      {/* Hairlines between the four blocks in every layout: the gaps show the line colour. */}
      <div className="grid gap-px overflow-hidden rounded-b-lg bg-line md:grid-cols-2 xl:grid-cols-4">
        <Block title={tr(vocab.contractValue)}>
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(m.originalContract), value: <Money value={summary.contractValue} plain /> },
              { label: tr(m.approvedVariations), value: <SignedAmount value={summary.approvedVariations} /> },
              { label: tr(vocab.revisedContractValue), value: <Money value={summary.revisedContractValue} plain strong /> },
              { label: tr(m.workDoneToDate), value: <Money value={summary.workDone} plain /> },
              { label: tr(m.certifiedToDate), value: <Money value={summary.certifiedToDate} plain /> },
              { label: tr(m.notYetCertified), value: <Money value={summary.uncertifiedWork} plain strong /> },
            ]}
          />
          <ProgressBar size="sm" value={summary.progressPct} tone="accent" label={tr(m.progressOf, { pct: formatPct(summary.progressPct) })} />
        </Block>

        <Block
          title={tr(m.advanceHeading)}
          footer={
            project.advancePct > 0 && (canBill || project.advanceReceipts.length > 0) ? (
              <Button size="sm" icon={HandCoins} onClick={() => setAdvanceOpen(true)} data-testid="record-advance">
                {tr(canBill && project.status !== 'closed' && project.advanceReceived < entitlement ? m.recordAdvance : m.advanceReceipts)}
              </Button>
            ) : undefined
          }
        >
          {project.advancePct > 0 ? (
            <>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(m.advanceEntitlement, { pct: formatPct(project.advancePct) }), value: <Money value={entitlement} plain /> },
                  { label: tr(m.advanceReceived), value: <Money value={summary.advanceReceived} plain /> },
                  { label: tr(m.advanceRecovered), value: <Money value={summary.advanceRecovered} plain /> },
                  { label: tr(m.advanceOutstanding), value: <Money value={summary.advanceOutstanding} plain strong /> },
                ]}
              />
              <p className="text-[13px] text-ink-2">{tr(m.advanceRecoveryRate, { pct: formatPct(project.advanceRecoveryPct) })}</p>
            </>
          ) : (
            <p className="text-sm text-ink-2">{tr(m.noAdvance)}</p>
          )}
        </Block>

        <Block
          title={tr(m.retentionHeading)}
          footer={
            <LinkButton to={path(`retention?project=${encodeURIComponent(project.id)}`)} size="sm" icon={Vault}>
              {tr(m.openLedger)}
            </LinkButton>
          }
        >
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(m.retentionHeldToDate), value: <Money value={ledger.held} plain /> },
              {
                label: ledger.retentionCapPct !== undefined ? tr(m.retentionCapOf, { pct: formatPct(ledger.retentionCapPct) }) : tr(m.retCap),
                value: ledger.capAmount !== undefined ? <Money value={ledger.capAmount} plain /> : <span className="text-ink-2">{tr(m.retentionNoCap)}</span>,
              },
              { label: tr(m.colReleased), value: <Money value={ledger.released} plain /> },
              { label: tr(m.colBalanceHeld), value: <Money value={ledger.balance} plain strong /> },
            ]}
          />
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
            <span>{tr(m.retentionRate, { pct: formatPct(project.retentionPct) })}</span>
            {ledger.capReached ? (
              <Badge tone="info" size="sm">
                {tr(m.capReached)}
              </Badge>
            ) : null}
          </p>
        </Block>

        <Block
          title={tr(m.nextCertificate)}
          footer={
            openIpc ? (
              <LinkButton to={path(`ipcs/${openIpc.id}`)} size="sm" variant="primary">
                {tr(m.openIt, { number: openIpc.number })}
              </LinkButton>
            ) : readyGross && billable && canBill ? (
              <Button size="sm" variant="primary" icon={FilePlus2} onClick={onDraft} data-testid="draft-next">
                {tr(m.draftNext)}
              </Button>
            ) : billable && !readyGross ? (
              <LinkButton to={path(`projects/${project.id}?tab=boq`)} size="sm" icon={ListChecks}>
                {tr(m.updateProgressFirst)}
              </LinkButton>
            ) : undefined
          }
        >
          {!billable ? (
            <p className="text-sm text-ink-2">{tr(m.notBillable)}</p>
          ) : openIpc ? (
            <>
              <p className="text-sm text-ink-2">{tr(m.openCertificate, { number: openIpc.number })}</p>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(vocab.thisGross), value: <Money value={openIpc.thisGross} plain /> },
                  { label: tr(m.nextReceivable), value: <Money value={openIpc.totalReceivable} plain strong /> },
                ]}
              />
            </>
          ) : readyGross ? (
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(m.nextGross), value: <Money value={readyGross.thisGross} plain /> },
                { label: tr(vocab.advanceRecovery), value: <SignedAmount value={-readyGross.advanceRecovery} /> },
                { label: tr(vocab.retention), value: <SignedAmount value={-readyGross.retention} /> },
                { label: tr(m.nextReceivable), value: <Money value={readyGross.totalReceivable} plain strong /> },
              ]}
            />
          ) : (
            <p className="text-sm text-ink-2">{tr(m.nothingToCertify)}</p>
          )}
        </Block>
      </div>

      {advanceOpen ? <AdvanceDialog open onClose={() => setAdvanceOpen(false)} project={project} canRecord={canBill && project.status !== 'closed'} /> : null}
    </Panel>
  );
}
