/** Everything recorded for one ledger posting, with the posting it reverses (or is reversed by). */
import { Link } from 'react-router-dom';
import { History, Undo2 } from 'lucide-react';
import type { User } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { getLedgerCategory, type LedgerEntry } from '@/core/ledger';
import { Alert, Badge, Button, Drawer, KeyValue, LinkButton, Money } from '@/core/ui';
import { dimensionInfo, posterId, refTypeLabel, type ReversalIndex } from '../lib/ledgerView';
import { DIMENSION_LABEL, fm, KIND_LABEL, SOURCE_LABEL } from '../messages';
import { DocText } from '@/group/shared/DocText';
import { SectorChip } from '@/group/shared/SectorChip';

export interface LedgerEntryDrawerProps {
  entry: LedgerEntry | null;
  reversals: ReversalIndex;
  /** The user who posted the entry, when the account still exists. */
  postedBy: (employeeId: string | undefined) => User | undefined;
  onClose: () => void;
  /** Open another posting (the pair of a reversal). */
  onOpen: (entry: LedgerEntry) => void;
  /** Filter the explorer to every posting of a document reference. */
  onShowDocument: (ref: string) => void;
}

export function LedgerEntryDrawer({ entry, reversals, postedBy, onClose, onOpen, onShowDocument }: LedgerEntryDrawerProps) {
  const { tr, lang, L, date, dateTime, num } = useI18n();
  const { path } = useWorkspace();
  if (!entry) return null;
  const category = getLedgerCategory(entry.sector, entry.category);
  const dimension = dimensionInfo(entry, lang);
  const poster = posterId(entry);
  const user = postedBy(poster ?? undefined);
  const original = entry.reversalOf ? reversals.byId.get(entry.reversalOf) : undefined;
  const reversal = reversals.reversedBy.get(entry.id);
  const dash = <span className="text-ink-3">—</span>;

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={tr(fm.entryTitle, { seq: entry.seq })}
      description={entry.ref ? `${refTypeLabel(entry.refType, lang) || tr(fm.document)} ${entry.ref}` : refTypeLabel(entry.refType, lang) || undefined}
      footer={
        entry.ref ? (
          <>
            <LinkButton to={path(`audit?q=${encodeURIComponent(entry.ref)}`)} icon={History}>
              {tr(fm.documentInAudit)}
            </LinkButton>
            <Button onClick={() => onShowDocument(entry.ref!)}>{tr(fm.showDocumentPostings)}</Button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {original ? (
          <Alert
            tone="warn"
            icon={Undo2}
            title={tr(fm.reversalOf, { seq: original.seq })}
            action={
              <Button size="sm" onClick={() => onOpen(original)}>
                {tr(fm.openPair, { seq: original.seq })}
              </Button>
            }
          >
            {tr(fm.reversalExplained)}
          </Alert>
        ) : null}
        {reversal ? (
          <Alert
            tone="warn"
            icon={Undo2}
            title={tr(fm.reversedBy, { seq: reversal.seq })}
            action={
              <Button size="sm" onClick={() => onOpen(reversal)}>
                {tr(fm.openPair, { seq: reversal.seq })}
              </Button>
            }
          >
            {tr(fm.reversedExplained, { date: date(reversal.date) })}
          </Alert>
        ) : null}

        {entry.source === 'compaction' ? <Alert tone="info">{tr(fm.summaryExplained)}</Alert> : null}

        <KeyValue
          columns={2}
          items={[
            { label: tr(fm.date), value: <span className="tabular">{date(entry.date, 'long')}</span> },
            { label: tr(fm.sector), value: <SectorChip sector={entry.sector} size="sm" label="full" /> },
            { label: tr(fm.category), value: category[lang] },
            { label: tr(fm.kind), value: <Badge icon={false}>{tr(KIND_LABEL[entry.kind])}</Badge> },
            { label: tr(fm.netAmount), value: <Money value={entry.amount} plain strong /> },
            { label: tr(fm.vatAmount), value: <Money value={entry.vat} plain /> },
            { label: tr(fm.total), value: <Money value={entry.amount + entry.vat} /> },
            { label: tr(fm.source), value: <Badge icon={false}>{tr(SOURCE_LABEL[entry.source])}</Badge> },
            { label: tr(fm.document), value: entry.ref ? <span className="num">{entry.ref}</span> : dash },
            { label: tr(fm.documentType), value: refTypeLabel(entry.refType, lang) || dash },
            {
              label: dimension ? tr(DIMENSION_LABEL[dimension.kind]) : tr(fm.dimension),
              value: dimension ? (
                <>
                  {dimension.name !== dimension.code ? <span className="block">{dimension.name}</span> : null}
                  <span className="num">{dimension.code}</span>
                </>
              ) : (
                dash
              ),
            },
            {
              label: tr(fm.postedBy),
              value: user ? (
                <Link
                  to={path(`users?user=${encodeURIComponent(user.employeeId)}`)}
                  title={tr(fm.openUserFile)}
                  className="rounded-sm decoration-ink-3 underline-offset-[3px] hover:underline"
                >
                  {L(user)} <span className="num font-normal text-ink-2">{user.employeeId}</span>
                </Link>
              ) : poster ? (
                <span className="num">{poster}</span>
              ) : (
                tr(fm.system)
              ),
            },
            { label: tr(fm.postedAt), value: <span className="tabular">{dateTime(entry.postedAt)}</span> },
            { label: tr(fm.entryId), value: <span className="num font-normal text-ink-2">{entry.id}</span> },
            ...(entry.summaryOf !== undefined ? [{ label: tr(fm.summaryOf), value: <span className="num">{num(entry.summaryOf)}</span> }] : []),
          ]}
        />

        <KeyValue
          columns={1}
          items={[
            { label: tr(fm.memoEn), value: entry.memo_en ? <span dir="ltr" lang="en" className="block text-end"><DocText text={entry.memo_en} /></span> : dash },
            { label: tr(fm.memoAr), value: entry.memo_ar ? <span dir="rtl" lang="ar" className="block text-start"><DocText text={entry.memo_ar} /></span> : dash },
          ]}
        />
      </div>
    </Drawer>
  );
}
