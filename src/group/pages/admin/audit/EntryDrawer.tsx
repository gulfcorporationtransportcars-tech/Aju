/**
 * One audit entry in full: what happened, who did it, the recorded details,
 * both hashes and where the entry sits in the chain. Read-only by design —
 * the only controls walk the chain, copy a hash or follow a link.
 */
import { useMemo } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, CircleCheck, CircleX, Lock, ListFilter, UserRound } from 'lucide-react';
import { GENESIS_HASH, verifyAuditChain, type AuditEntry, type AuditMeta } from '@/core/audit';
import { useAuth } from '@/core/auth';
import { fiscalYearOf, fiscalYearRange, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Badge, Button, Drawer, IconButton, KeyValue, LinkButton, Money } from '@/core/ui';
import { DocText } from '@/group/shared/DocText';
import { CopyButton } from '../shared/CopyButton';
import { countText, ENTRY_COUNT } from '../shared/count';
import { DepartmentChip } from '../shared/DepartmentChip';
import { ActionBadge } from './ActionBadge';
import { actorRoleLabel, entityLabel, isMoneyMeta, metaLabel } from './lib';
import { m } from './messages';

export interface EntryDrawerProps {
  /** Sequence number of the entry to show. */
  seq: number;
  /** The entries on screen in chain order: the live trail, preceded by the archive when it is loaded. */
  chain: readonly AuditEntry[];
  /** Hash that precedes the first entry of `chain`. */
  anchorHash: string;
  open: boolean;
  onClose: () => void;
  /** Open another entry of the chain. */
  onOpen: (seq: number) => void;
  /** Filter the log to one actor and close the drawer. */
  onFilterActor: (actorId: string) => void;
}

function MetaValue({ name, value }: { name: string; value: AuditMeta[string] }) {
  const { tr } = useI18n();
  if (value === null || value === '') return <span className="text-ink-3">{tr(m.emptyValue)}</span>;
  if (typeof value === 'boolean') return <span>{tr(value ? m.yes : m.no)}</span>;
  if (typeof value === 'number') {
    return (
      <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
        <span className="num">{String(value)}</span>
        {isMoneyMeta(name, value) ? (
          <span className="text-[13px] text-ink-2">
            (<Money value={value} tone="none" />)
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span dir="auto" className="break-words">
      {value}
    </span>
  );
}

function HashRow({ label, hash, note }: { label: string; hash: string; note?: string }) {
  const { tr } = useI18n();
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-ink-2">{label}</p>
        <CopyButton value={hash} label={`${tr(m.copyHash)}: ${label}`} />
      </div>
      <code dir="ltr" className="mt-1 block rounded-md bg-sunken px-2.5 py-2 text-start font-mono text-xs break-all text-ink select-all">
        {hash}
      </code>
      {note ? <p className="mt-1 text-[13px] text-ink-2">{note}</p> : null}
    </div>
  );
}

function Heading({ children }: { children: string }) {
  return <h3 className="mb-3 text-sm font-semibold text-ink">{children}</h3>;
}

export function EntryDrawer({ seq, chain: entries, anchorHash, open, onClose, onOpen, onFilterActor }: EntryDrawerProps) {
  const { tr, lang, date, time, num } = useI18n();
  const { path } = useWorkspace();
  const users = useAuth((state) => state.users);

  const found = useMemo(() => {
    // Sequence numbers are consecutive, so the position follows from the first one; fall back to a search.
    const first = entries[0];
    let index = first ? seq - first.seq : -1;
    if (index < 0 || index >= entries.length || entries[index]?.seq !== seq) index = entries.findIndex((entry) => entry.seq === seq);
    if (index < 0) return null;
    const entry = entries[index] as AuditEntry;
    const previous = index > 0 ? entries[index - 1] : undefined;
    const next = index < entries.length - 1 ? entries[index + 1] : undefined;
    const linked = verifyAuditChain([entry], previous ? previous.hash : anchorHash).valid;
    return { entry, index, previous, next, linked };
  }, [entries, anchorHash, seq]);

  if (!found) return null;
  const { entry, index, previous, next, linked } = found;

  const user = users.find((candidate) => candidate.employeeId === entry.actorId);
  const actorName = lang === 'ar' ? entry.actorName_ar : entry.actorName_en;
  const metaEntries = entry.meta ? Object.entries(entry.meta) : [];
  const hasNumbers = metaEntries.some(([, value]) => typeof value === 'number');
  const isPosting = (entry.action === 'post' || entry.action === 'payment') && Boolean(entry.entityId);
  const fy = fiscalYearRange(fiscalYearOf(toOmanDate(entry.at)));
  const prevNote = previous ? undefined : tr(anchorHash === GENESIS_HASH ? m.prevIsGenesis : m.prevIsAnchor);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={tr(m.entryTitle, { seq: num(entry.seq) })}
      description={
        <span className="inline-flex items-center gap-1.5">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          {tr(m.entryReadOnly)}
        </span>
      }
      footer={
        <Button variant="primary" onClick={onClose}>
          {tr(common.close)}
        </Button>
      }
    >
      <div className="flex flex-col gap-6" data-testid="entry-drawer" data-seq={entry.seq}>
        <div className="flex flex-wrap items-center gap-2">
          <ActionBadge action={entry.action} />
          <DepartmentChip department={entry.workspace} />
        </div>

        <section>
          <Heading>{tr(m.what)}</Heading>
          <div className="mb-4 flex flex-col gap-2 rounded-lg border border-line bg-canvas px-3.5 py-3 text-sm text-ink">
            <p lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className="font-medium">
              <DocText text={lang === 'ar' ? entry.summary_ar : entry.summary_en} />
            </p>
            <p lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'} className="text-ink-2">
              <DocText text={lang === 'ar' ? entry.summary_en : entry.summary_ar} />
            </p>
          </div>
          <KeyValue
            dense
            items={[
              {
                label: tr(m.recordedAt),
                value: (
                  <span className="tabular">
                    {date(entry.at, 'long')} {time(entry.at)}
                  </span>
                ),
              },
              { label: tr(m.recordedUtc), value: <span className="num font-normal text-ink-2">{entry.at}</span> },
              { label: tr(m.recordType), value: tr(entityLabel(entry.entity)) },
              { label: tr(m.recordId), value: entry.entityId ? <span className="num break-all whitespace-normal">{entry.entityId}</span> : '—' },
            ]}
          />
          {isPosting && entry.entityId ? (
            <LinkButton
              size="sm"
              icon={BookOpen}
              className="mt-3"
              to={path(`ledger?ref=${encodeURIComponent(entry.entityId)}&from=${fy.start}&to=${fy.end}`)}
            >
              {tr(m.openInLedger)}
            </LinkButton>
          ) : null}
        </section>

        <section>
          <Heading>{tr(m.who)}</Heading>
          <KeyValue
            dense
            items={[
              { label: tr(lang === 'ar' ? m.nameAr : m.nameEn), value: actorName },
              {
                label: tr(lang === 'ar' ? m.nameEn : m.nameAr),
                value: (
                  <span dir="auto" className="font-normal text-ink-2">
                    {lang === 'ar' ? entry.actorName_en : entry.actorName_ar}
                  </span>
                ),
              },
              { label: tr(m.employeeId), value: <span className="num">{entry.actorId}</span> },
              { label: tr(m.roleAtTime), value: tr(actorRoleLabel(entry.actorRole)) },
            ]}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {user ? (
              <LinkButton size="sm" icon={UserRound} to={path(`users?user=${encodeURIComponent(user.employeeId)}`)}>
                {tr(m.openUserFile)}
              </LinkButton>
            ) : null}
            <Button size="sm" icon={ListFilter} onClick={() => onFilterActor(entry.actorId)} data-testid="entry-filter-actor">
              {tr(m.showUserEntries)}
            </Button>
          </div>
        </section>

        <section>
          <Heading>{tr(m.metadata)}</Heading>
          {metaEntries.length > 0 ? (
            <>
              <KeyValue
                columns={1}
                dense
                className="rounded-lg border border-line px-3.5"
                items={metaEntries.map(([key, value]) => {
                  const label = metaLabel(key);
                  return {
                    label: label ? (
                      <span className="flex flex-col items-start">
                        <span className="text-ink">{tr(label)}</span>
                        <span className="num text-xs text-ink-3">{key}</span>
                      </span>
                    ) : (
                      <span className="num text-ink">{key}</span>
                    ),
                    value: <MetaValue name={key} value={value} />,
                  };
                })}
              />
              {hasNumbers ? <p className="mt-2 text-[13px] text-ink-2">{tr(m.metadataNote)}</p> : null}
            </>
          ) : (
            <p className="text-sm text-ink-2">{tr(m.noMetadata)}</p>
          )}
        </section>

        <section>
          <Heading>{tr(m.chain)}</Heading>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div className="flex items-center gap-1">
              <IconButton
                icon={ChevronLeft}
                flipIcon
                size="sm"
                variant="secondary"
                label={tr(m.previousEntry)}
                disabled={!previous}
                onClick={() => previous && onOpen(previous.seq)}
                data-testid="entry-previous"
              />
              <IconButton
                icon={ChevronRight}
                flipIcon
                size="sm"
                variant="secondary"
                label={tr(m.nextEntry)}
                disabled={!next}
                onClick={() => next && onOpen(next.seq)}
                data-testid="entry-next"
              />
              <p className="ms-2 text-sm text-ink-2" data-testid="entry-position">
                {tr(m.chainPosition, { position: num(index + 1), entries: countText(entries.length, ENTRY_COUNT, lang) })}
              </p>
            </div>
            <Badge tone={linked ? 'good' : 'bad'} icon={linked ? CircleCheck : CircleX}>
              {tr(linked ? m.linkOk : m.linkBroken)}
            </Badge>
          </div>
          <div className="flex flex-col gap-3">
            <HashRow label={tr(m.hash)} hash={entry.hash} />
            <HashRow label={tr(m.prevHash)} hash={entry.prevHash} note={prevNote} />
          </div>
        </section>
      </div>
    </Drawer>
  );
}
