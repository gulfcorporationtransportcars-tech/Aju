/**
 * Municipal compliance and renewals: the register of the branch's licences, contracts, certificates and staff
 * health cards, sorted by urgency, with tiles by state, a 12-month renewal calendar, renewal and new documents,
 * and the branch's registration (licence, activity, address) at the top.
 *
 * Address bar: `?status=expired|critical|warning|ok`, `?type=<document type>`, `?doc=<id>` (opens a document),
 * `?branch=<id>` (another branch than the one this device works in).
 */
import { useMemo, useState } from 'react';
import { CircleCheck, CircleX, FilePlus2, IdCard, MapPinned, MoreHorizontal, Pencil, RefreshCw, TriangleAlert, type LucideIcon } from 'lucide-react';
import { COMPANY } from '@/core/company';
import { formatDate, monthKey, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import type { Msg } from '@/core/types';
import {
  Alert,
  Button,
  DataTable,
  DropdownMenu,
  EmptyState,
  ExpiryBadge,
  IconButton,
  KeyValue,
  LinkButton,
  PageHeader,
  Panel,
  Select,
  StatTile,
  type Column,
  type Tone,
} from '@/core/ui';
import {
  COMPLIANCE_DOC_TYPES,
  COMPLIANCE_TYPE_LABELS,
  EXPIRY_STATUS_LABELS,
  complianceDocs,
  useRestaurant,
  type ComplianceAlert,
  type ComplianceDocType,
} from '@/sectors/restaurant/data';
import { ComplianceDocForm, useRestaurantStaff, type DocFormMode } from './components/ComplianceDocForm';
import { ComplianceDrawer, DaysLeft, RenewalCalendar, holderOf } from './components/ComplianceParts';
import { RenewDocModal } from './components/RenewDocModal';
import { BranchSelect, OtherBranchNote, countText, useBranchChoice } from './components/shared';
import { COMPLIANCE_BUCKETS, bucketCounts, renewalTimeline, type ComplianceBucket } from './lib';
import { COUNTS, comp, m } from './messages';

const TILES: readonly { bucket: ComplianceBucket; label: Msg; hint: Msg; tone: Tone; icon: LucideIcon }[] = [
  { bucket: 'expired', label: comp.tileExpired, hint: comp.tileExpiredHint, tone: 'bad', icon: CircleX },
  { bucket: 'critical', label: comp.tileCritical, hint: comp.tileCriticalHint, tone: 'bad', icon: TriangleAlert },
  { bucket: 'warning', label: comp.tileWarning, hint: comp.tileWarningHint, tone: 'warn', icon: TriangleAlert },
  { bucket: 'ok', label: comp.tileOk, hint: comp.tileOkHint, tone: 'good', icon: CircleCheck },
];

const isBucket = (value: string | null): value is ComplianceBucket => COMPLIANCE_BUCKETS.includes(value as ComplianceBucket);
const isType = (value: string | null): value is ComplianceDocType => COMPLIANCE_DOC_TYPES.includes(value as ComplianceDocType);

export default function CompliancePage() {
  const { tr, L, lang, date } = useI18n();
  useDocumentTitle(tr(comp.title));
  const { path } = useWorkspace();
  const data = useRestaurant();
  const choice = useBranchChoice();
  const { branchId, branch } = choice;
  const staff = useRestaurantStaff();
  const [params, patch] = useQueryParams();
  const today = todayISO();

  const status = isBucket(params.get('status')) ? (params.get('status') as ComplianceBucket) : null;
  const type = isType(params.get('type')) ? (params.get('type') as ComplianceDocType) : null;

  const [form, setForm] = useState<DocFormMode | null>(null);
  const [renewingId, setRenewingId] = useState<string | null>(null);

  const alerts = useMemo(() => complianceDocs(data, branchId, today), [data, branchId, today]);
  const counts = useMemo(() => bucketCounts(alerts), [alerts]);
  const timeline = useMemo(() => renewalTimeline(alerts, today), [alerts, today]);
  const rows = useMemo(() => alerts.filter((alert) => (!status || alert.status === status) && (!type || alert.doc.type === type)), [alerts, status, type]);

  const cardHolders = useMemo(
    () => new Set(alerts.filter((alert) => alert.doc.type === 'health_card' && alert.doc.holderId).map((alert) => alert.doc.holderId!)),
    [alerts],
  );
  const withoutCard = staff.filter((user) => user.branchId === branchId && !cardHolders.has(user.employeeId));
  const licence = alerts.find((alert) => alert.doc.type === 'municipal_license' && alert.doc.number === branch?.licenseNo) ?? alerts.find((alert) => alert.doc.type === 'municipal_license');

  const opened = alerts.find((alert) => alert.doc.id === params.get('doc')) ?? null;
  const renewing = alerts.find((alert) => alert.doc.id === renewingId)?.doc ?? null;
  const openDoc = (alert: ComplianceAlert) => patch({ doc: alert.doc.id });
  const closeDoc = () => patch({ doc: '' });

  const filtersOn = status !== null || type !== null;
  const clearFilters = () => patch({ status: '', type: '' });

  /* --------------------------------- columns -------------------------------- */

  const columns: Column<ComplianceAlert>[] = [
    {
      key: 'document',
      header: tr(comp.colDocument),
      cell: (alert) => {
        const holder = holderOf(alert.doc, lang);
        return (
          <div className="flex min-w-32 flex-col @min-[40rem]:min-w-44">
            <span className="font-medium">{L(alert.doc, 'title')}</span>
            <span className="text-[13px] text-ink-2">
              {holder?.role ? holder.role : tr(COMPLIANCE_TYPE_LABELS[alert.doc.type])}
            </span>
          </div>
        );
      },
      sortValue: (alert) => L(alert.doc, 'title'),
    },
    {
      key: 'type',
      header: tr(comp.colType),
      cell: (alert) => <span className="text-ink-2">{tr(COMPLIANCE_TYPE_LABELS[alert.doc.type])}</span>,
      sortValue: (alert) => COMPLIANCE_DOC_TYPES.indexOf(alert.doc.type),
      hideBelowWidth: 1152,
    },
    {
      key: 'number',
      header: tr(comp.colNumber),
      cell: (alert) => <span className="num whitespace-nowrap">{alert.doc.number}</span>,
      sortValue: (alert) => alert.doc.number,
      hideBelowWidth: 640,
    },
    {
      key: 'issued',
      header: tr(comp.colIssued),
      cell: (alert) => <span className="num whitespace-nowrap">{date(alert.doc.issueDate, 'short')}</span>,
      sortValue: (alert) => alert.doc.issueDate,
      hideBelowWidth: 1024,
    },
    {
      key: 'expires',
      header: tr(comp.colExpires),
      cell: (alert) => <span className="num whitespace-nowrap">{date(alert.doc.expiryDate, 'short')}</span>,
      sortValue: (alert) => alert.doc.expiryDate,
      hideBelowWidth: 768,
    },
    {
      key: 'daysLeft',
      header: tr(comp.colDaysLeft),
      align: 'end',
      cell: (alert) => (
        <span className="whitespace-nowrap">
          <DaysLeft daysLeft={alert.daysLeft} />
        </span>
      ),
      sortValue: (alert) => alert.daysLeft,
    },
    {
      key: 'status',
      header: tr(comp.colStatus),
      cell: (alert) => <ExpiryBadge date={alert.doc.expiryDate} />,
      sortValue: (alert) => alert.daysLeft,
      // On a phone the days-left column (worded, coloured) carries the state.
      hideBelowWidth: 640,
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      cell: (alert) => (
        <span className="inline-flex items-center gap-1">
          <Button size="sm" icon={RefreshCw} className="@max-[40rem]:hidden" onClick={() => setRenewingId(alert.doc.id)} data-testid={`compliance-renew-${alert.doc.number}`} aria-label={tr(comp.renewName, { title: L(alert.doc, 'title') })}>
            {tr(comp.renew)}
          </Button>
          <DropdownMenu
            label={tr(comp.docActions, { title: L(alert.doc, 'title') })}
            align="end"
            trigger={<IconButton icon={MoreHorizontal} label={tr(comp.docActions, { title: L(alert.doc, 'title') })} />}
            items={[
              { id: 'renew', label: tr(comp.renew), icon: RefreshCw, onSelect: () => setRenewingId(alert.doc.id) },
              { id: 'details', label: tr(comp.details), icon: IdCard, onSelect: () => openDoc(alert) },
              { id: 'edit', label: tr(comp.editDetails), icon: Pencil, onSelect: () => setForm({ kind: 'edit', doc: alert.doc }) },
            ]}
          />
        </span>
      ),
    },
  ];

  const branchName = branch ? L(branch) : '';

  return (
    <>
      <PageHeader
        title={tr(comp.title)}
        subtitle={tr(comp.subtitle)}
        actions={
          <>
            <BranchSelect choice={choice} />
            <Button variant="primary" icon={FilePlus2} onClick={() => setForm({ kind: 'add', branchId })} data-testid="compliance-add">
              {tr(comp.addDocument)}
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <OtherBranchNote choice={choice} />

        {branch ? (
          <Panel
            title={branchName}
            subtitle={tr(comp.registration)}
            actions={
              <LinkButton to={path('branches')} size="sm" variant="ghost" icon={MapPinned}>
                {tr(comp.editBranch)}
              </LinkButton>
            }
          >
            <KeyValue
              columns={4}
              items={[
                { label: tr(comp.licenceNo), value: <span className="num font-semibold" data-testid="compliance-licence-no">{branch.licenseNo}</span> },
                { label: tr(comp.activity), value: <span className="num font-semibold">{branch.activityCode || '—'}</span> },
                {
                  label: tr(comp.licenceValid),
                  value: licence ? <ExpiryBadge date={licence.doc.expiryDate} showDate /> : <span className="text-bad">{tr(comp.licenceMissing)}</span>,
                },
                { label: tr(comp.cr), value: <span className="num">{COMPANY.cr}</span> },
                { label: tr(comp.address), value: L(branch, 'address') || '—' },
              ]}
            />
          </Panel>
        ) : null}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="compliance-tiles">
          {TILES.map((tile) => (
            <StatTile
              key={tile.bucket}
              label={tr(tile.label)}
              value={counts[tile.bucket]}
              icon={tile.icon}
              tone={counts[tile.bucket] > 0 ? tile.tone : 'neutral'}
              hint={counts[tile.bucket] > 0 ? tr(tile.hint) : countText(0, COUNTS.documents, lang)}
              onClick={() => patch({ status: status === tile.bucket ? '' : tile.bucket })}
              className={status === tile.bucket ? 'border-accent bg-accent-soft/40' : undefined}
            />
          ))}
        </div>

        {withoutCard.length > 0 ? (
          <Alert
            tone="warn"
            icon={IdCard}
            title={tr(comp.missingCardsTitle)}
            action={
              <span className="flex flex-wrap gap-2">
                {withoutCard.slice(0, 3).map((user) => (
                  <Button key={user.employeeId} size="sm" onClick={() => setForm({ kind: 'add', branchId, type: 'health_card', holderId: user.employeeId })}>
                    {tr(comp.addCardFor, { name: lang === 'ar' ? user.name_ar : user.name_en })}
                  </Button>
                ))}
              </span>
            }
          >
            {tr(withoutCard.length === 1 ? comp.missingCardBody : comp.missingCardsBody, {
              names: withoutCard.map((user) => (lang === 'ar' ? user.name_ar : user.name_en)).join(lang === 'ar' ? '، ' : ', '),
            })}
          </Alert>
        ) : null}

        <div className="grid gap-4 min-[1700px]:grid-cols-12">
          <div className="min-w-0 min-[1700px]:col-span-8">
            <Panel title={tr(comp.registerTitle)} subtitle={countText(alerts.length, COUNTS.documents, lang)} padding="none">
              <DataTable
                bare
                caption={tr(comp.registerCaption)}
                columns={columns}
                rows={rows}
                rowKey={(alert) => alert.doc.id}
                onRowClick={openDoc}
                initialSort={{ key: 'daysLeft', dir: 'asc' }}
                pageSize={20}
                search={{
                  placeholder: tr(comp.search),
                  text: (alert) =>
                    `${alert.doc.title_ar} ${alert.doc.title_en} ${alert.doc.number} ${alert.doc.holderName_ar ?? ''} ${alert.doc.holderName_en ?? ''} ${alert.doc.holderId ?? ''}`,
                }}
                toolbar={
                  <>
                    <Select
                      aria-label={tr(comp.statusFilter)}
                      className="w-full sm:w-48"
                      value={status ?? 'all'}
                      onChange={(value) => patch({ status: value === 'all' ? '' : value })}
                      options={[
                        { value: 'all', label: tr(comp.allStatuses) },
                        ...COMPLIANCE_BUCKETS.map((bucket) => ({ value: bucket, label: `${tr(EXPIRY_STATUS_LABELS[bucket])} (${counts[bucket]})` })),
                      ]}
                    />
                    <Select
                      aria-label={tr(comp.typeFilter)}
                      className="w-full sm:w-56"
                      value={type ?? 'all'}
                      onChange={(value) => patch({ type: value === 'all' ? '' : value })}
                      options={[{ value: 'all', label: tr(comp.allTypes) }, ...COMPLIANCE_DOC_TYPES.map((value) => ({ value, label: tr(COMPLIANCE_TYPE_LABELS[value]) }))]}
                    />
                  </>
                }
                rowClassName={(alert) => (alert.status === 'expired' ? 'bg-bad-soft/30' : undefined)}
                csv={{
                  filename: `${tr(comp.csvName)}-${branchId}-${today}`,
                  headers: [
                    tr(comp.csvBranch),
                    tr(comp.colType),
                    tr(comp.colDocument),
                    tr(comp.colNumber),
                    tr(comp.colHolder),
                    tr(comp.colRole),
                    tr(comp.colIssued),
                    tr(comp.colExpires),
                    tr(comp.colDaysLeft),
                    tr(comp.colStatus),
                  ],
                  row: (alert) => {
                    const holder = holderOf(alert.doc, lang);
                    return [
                      branchName,
                      tr(COMPLIANCE_TYPE_LABELS[alert.doc.type]),
                      L(alert.doc, 'title'),
                      alert.doc.number,
                      holder?.name ?? '',
                      holder?.role ?? '',
                      formatDate(alert.doc.issueDate, lang, 'short'),
                      formatDate(alert.doc.expiryDate, lang, 'short'),
                      alert.daysLeft,
                      tr(EXPIRY_STATUS_LABELS[alert.status]),
                    ];
                  },
                }}
                empty={
                  filtersOn ? (
                    <EmptyState title={tr(m.noMatchTitle)} description={tr(m.noMatchBody)} action={<Button onClick={clearFilters}>{tr(m.clearFilters)}</Button>} />
                  ) : (
                    <EmptyState
                      icon={FilePlus2}
                      title={tr(comp.emptyTitle)}
                      description={tr(comp.emptyBody)}
                      action={
                        <Button variant="primary" icon={FilePlus2} onClick={() => setForm({ kind: 'add', branchId })}>
                          {tr(comp.addDocument)}
                        </Button>
                      }
                    />
                  )
                }
              />
            </Panel>
          </div>
          <div className="min-w-0 min-[1700px]:col-span-4">
            <RenewalCalendar timeline={timeline} currentMonth={monthKey(today)} onOpen={openDoc} />
          </div>
        </div>
      </div>

      {opened ? (
        <ComplianceDrawer
          alert={opened}
          open
          onClose={closeDoc}
          onRenew={() => setRenewingId(opened.doc.id)}
          onEdit={() => setForm({ kind: 'edit', doc: opened.doc })}
        />
      ) : null}
      {form ? (
        <ComplianceDocForm
          key={form.kind === 'edit' ? form.doc.id : `new-${form.type ?? ''}-${form.holderId ?? ''}`}
          mode={form}
          open
          onClose={() => setForm(null)}
          cardHolders={cardHolders}
        />
      ) : null}
      {renewing ? <RenewDocModal key={renewing.id} doc={renewing} open onClose={() => setRenewingId(null)} /> : null}
    </>
  );
}
