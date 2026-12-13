/**
 * Subcontract work orders and payment tracking: the register of work orders (value, progress, certified to
 * date, retention held, paid, balance), the work order in full with its payment certificates, and the
 * subcontractor directory. The QS and the manager issue orders, certify and pay; the site engineer follows
 * them and keeps the progress up to date.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Contact, FileStack, Handshake, Pencil, Plus, Vault, Wallet, X } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { formatAmount, ratioPct } from '@/core/money';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  IconButton,
  Money,
  PageHeader,
  ProgressBar,
  SearchInput,
  Select,
  StatTile,
  Tabs,
  matchesSearch,
  type Column,
  type TabItem,
} from '@/core/ui';
import {
  bilingualText,
  subcontractStatusLabels,
  subcontractSummaries,
  useConstruction,
  vocab,
  type SubcontractStatus,
  type SubcontractSummary,
} from '@/sectors/construction/data';
import { ProjectFilter, SubcontractStatusBadge } from './components/bits';
import { SubcontractDrawer } from './components/SubcontractDrawer';
import { SubcontractFormModal, SubcontractorFormModal } from './components/SubcontractForms';
import { useCounted, usePermissions, useUrlState } from './hooks';
import {
  INACTIVE_ICON,
  SUBCONTRACT_STATUSES,
  formatPct,
  parseSubcontractTab,
  sortProjects,
  subcontractTotalsOf,
  subcontractorRollups,
  type SubcontractTab,
  type SubcontractorRollup,
} from './lib';
import { m } from './messages';

const isStatus = (value: string | null): value is SubcontractStatus => value !== null && (SUBCONTRACT_STATUSES as readonly string[]).includes(value);

type Dialog = { kind: 'subcontractor'; subcontractorId?: string } | null;

export default function SubcontractsPage() {
  const { tr, L, lang, date, money } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const permissions = usePermissions();
  const counted = useCounted();
  const [params, setParams] = useUrlState();
  const [query, setQuery] = useState('');
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [startWith, setStartWith] = useState<{ orderId: string; action: 'certify' | 'progress' } | null>(null);
  useDocumentTitle(tr(m.subcontractsTitle));

  const tab = parseSubcontractTab(params.get('tab'));
  const projectParam = params.get('project');
  const projectFilter = data.projects.find((project) => project.id === projectParam || project.code === projectParam);
  const statusFilter = isStatus(params.get('status')) ? (params.get('status') as SubcontractStatus) : '';
  const subParam = params.get('sub');
  const subFilter = subParam ? data.subcontractors.find((candidate) => candidate.id === subParam) : undefined;
  const orderParam = params.get('order');
  const selected = orderParam ? data.subcontractOrders.find((order) => order.id === orderParam || order.number === orderParam) : undefined;
  const creating = params.get('new') === '1' && permissions.canManageSubcontracts;

  /* --------------------------------- figures -------------------------------- */
  const all = useMemo(() => subcontractSummaries(data), [data]);
  const scoped = useMemo(() => (projectFilter ? all.filter((summary) => summary.order.projectId === projectFilter.id) : all), [all, projectFilter]);
  const open = scoped.filter((summary) => summary.order.status !== 'closed');
  const kpis = useMemo(() => subcontractTotalsOf(scoped), [scoped]);
  const boqItems = useMemo(() => new Map(data.boqItems.map((item) => [item.id, item])), [data.boqItems]);
  const projects = useMemo(() => {
    const used = new Set(data.subcontractOrders.map((order) => order.projectId));
    return sortProjects(data.projects.filter((project) => project.status === 'active' || project.status === 'planning' || used.has(project.id)));
  }, [data.projects, data.subcontractOrders]);

  const visible = useMemo(
    () =>
      scoped
        .filter((summary) => !statusFilter || summary.order.status === statusFilter)
        .filter((summary) => !subFilter || summary.order.subcontractorId === subFilter.id)
        .filter(({ order, subcontractor, project }) =>
          matchesSearch(
            `${order.number} ${order.scope_ar} ${order.scope_en} ${subcontractor?.name_ar ?? ''} ${subcontractor?.name_en ?? ''} ${subcontractor?.trade_ar ?? ''} ${subcontractor?.trade_en ?? ''} ${project?.code ?? ''} ${project?.name_ar ?? ''} ${project?.name_en ?? ''} ${order.boqItemId ? (boqItems.get(order.boqItemId)?.code ?? '') : ''}`,
            query,
          ),
        ),
    [scoped, statusFilter, subFilter, query, boqItems],
  );
  const totals = useMemo(() => subcontractTotalsOf(visible), [visible]);
  const rollups = useMemo(() => subcontractorRollups(data.subcontractors, all), [data.subcontractors, all]);

  const openOrder = (orderId: string, action?: 'certify' | 'progress') => {
    setStartWith(action ? { orderId, action } : null);
    setParams({ order: orderId }, { push: true });
  };
  const closeOrder = () => {
    setStartWith(null);
    setParams({ order: null });
  };

  /* --------------------------------- columns -------------------------------- */
  const orderColumns = useMemo<Column<SubcontractSummary>[]>(
    () => [
      {
        key: 'number',
        header: tr(m.workOrderNo),
        cell: ({ order, project, subcontractor }) => (
          <span className="flex flex-col items-start gap-0.5">
            <span className="num font-medium whitespace-nowrap text-accent-ink">{order.number}</span>
            {/* On a phone the subcontractor column gives way: the name rides along with the number. */}
            {subcontractor ? <span className="max-w-40 text-[13px] font-medium sm:hidden">{L(subcontractor)}</span> : null}
            <span className="tabular text-xs text-ink-2">{date(order.date, 'short')}</span>
            {project ? (
              <Link to={path(`projects/${project.id}`)} className="num text-xs whitespace-nowrap text-ink-2 hover:text-accent-ink hover:underline" title={L(project)}>
                {project.code}
              </Link>
            ) : null}
            <span className="mt-0.5 md:hidden">
              <SubcontractStatusBadge status={order.status} size="sm" />
            </span>
          </span>
        ),
        sortValue: ({ order }) => order.number,
        footer: tr(m.totalRow),
      },
      {
        key: 'subcontractor',
        header: tr(vocab.subcontractor),
        cell: ({ subcontractor }) =>
          subcontractor ? (
            <span className="flex max-w-40 min-w-32 flex-col">
              <span className="font-medium">{L(subcontractor)}</span>
              <span className="truncate text-xs text-ink-2" title={L(subcontractor, 'trade')}>
                {L(subcontractor, 'trade')}
              </span>
            </span>
          ) : (
            '—'
          ),
        sortValue: ({ subcontractor }) => (subcontractor ? L(subcontractor) : null),
        hideBelow: 'sm',
      },
      {
        key: 'scope',
        header: tr(m.scopeAndItem),
        cell: ({ order }) => (
          <span className="flex max-w-48 min-w-40 flex-col gap-0.5">
            <span className="line-clamp-2 text-[13px]" title={L(order, 'scope')}>
              {L(order, 'scope')}
            </span>
            {order.boqItemId ? <span className="num self-start text-xs text-ink-2">{boqItems.get(order.boqItemId)?.code}</span> : null}
          </span>
        ),
        sortValue: ({ order }) => (order.boqItemId ? (boqItems.get(order.boqItemId)?.code ?? null) : null),
        // Follows the width of the table (sidebar open or closed), not the window.
        hideBelowWidth: 1024,
      },
      {
        key: 'value',
        header: tr(m.valueOmr),
        align: 'end',
        cell: ({ value }) => <Money value={value} plain />,
        sortValue: ({ value }) => value,
        footer: <Money value={totals.value} plain />,
      },
      {
        key: 'progress',
        header: tr(vocab.progress),
        cell: ({ order, certifiedPct }) => (
          <span className="flex w-28 flex-col gap-1">
            <span className="flex items-center gap-2">
              <ProgressBar value={order.progressPct} size="sm" className="flex-1" />
              <span className="num w-10 text-xs ltr:text-end rtl:text-start">{formatPct(order.progressPct)}</span>
            </span>
            <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.certifiedShort, { pct: formatPct(certifiedPct) })}</span>
          </span>
        ),
        sortValue: ({ order }) => order.progressPct,
        hideBelow: 'sm',
      },
      {
        key: 'certified',
        header: tr(m.certifiedOmr),
        align: 'end',
        // Certified to date and, under it, the retention still held from it.
        cell: ({ certified, retentionBalance }) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={certified} plain />
            <span className="text-xs whitespace-nowrap text-ink-2">
              {tr(m.retentionShort)} <Money value={retentionBalance} plain />
            </span>
          </span>
        ),
        sortValue: ({ certified }) => certified,
        footer: (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={totals.certified} plain />
            <span className="text-xs font-normal whitespace-nowrap text-ink-2">
              {tr(m.retentionShort)} <Money value={totals.retentionBalance} plain />
            </span>
          </span>
        ),
        hideBelow: 'md',
      },
      {
        key: 'balance',
        header: tr(m.balancePayable),
        align: 'end',
        // What is certified and not yet paid and, under it, what has been paid.
        cell: ({ balance, paid }) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={balance} plain strong={balance > 0} />
            <span className="text-xs whitespace-nowrap text-ink-2">
              {tr(m.paidShort)} <Money value={paid} plain />
            </span>
          </span>
        ),
        sortValue: ({ balance }) => balance,
        footer: (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={totals.balance} plain />
            <span className="text-xs font-normal whitespace-nowrap text-ink-2">
              {tr(m.paidShort)} <Money value={totals.paid} plain />
            </span>
          </span>
        ),
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: (summary) => (
          <span className="flex flex-col items-start gap-1.5">
            <SubcontractStatusBadge status={summary.order.status} size="sm" />
            {permissions.canManageSubcontracts && summary.order.status !== 'closed' && summary.uncertified > 0 ? (
              <Button size="sm" onClick={() => openOrder(summary.order.id, 'certify')}>
                {tr(m.certify)}
              </Button>
            ) : null}
          </span>
        ),
        sortValue: ({ order }) => SUBCONTRACT_STATUSES.indexOf(order.status),
        hideBelow: 'md',
      },
    ],
    // `openOrder` only wraps stable setters, so it is not a dependency.
    [tr, L, date, path, boqItems, totals, permissions.canManageSubcontracts],
  );

  const directoryColumns = useMemo<Column<SubcontractorRollup>[]>(
    () => [
      {
        key: 'name',
        header: tr(vocab.subcontractor),
        cell: ({ subcontractor }) => (
          <span className="flex max-w-48 min-w-40 flex-col">
            <span className="font-medium text-accent-ink">{L(subcontractor)}</span>
            <span className="text-xs text-ink-2">
              {/* Isolated, so the other script's punctuation stays at its own end ("Decor Est."). */}
              <bdi lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? subcontractor.name_en : subcontractor.name_ar}</bdi>
            </span>
            {/* On a phone the contact column gives way: the phone number rides along with the name. */}
            <span className="num self-start text-xs text-ink-2 sm:hidden">{subcontractor.phone}</span>
            {subcontractor.active ? null : (
              <span className="mt-1">
                <Badge tone="neutral" icon={INACTIVE_ICON} size="sm">
                  {tr(m.inactive)}
                </Badge>
              </span>
            )}
          </span>
        ),
        sortValue: ({ subcontractor }) => L(subcontractor),
        footer: tr(m.totalRow),
      },
      {
        key: 'trade',
        header: tr(m.specialty),
        cell: ({ subcontractor }) => <span className="block max-w-36 min-w-28 text-[13px]">{L(subcontractor, 'trade')}</span>,
        sortValue: ({ subcontractor }) => L(subcontractor, 'trade'),
        hideBelow: 'md',
      },
      {
        key: 'contact',
        header: tr(m.contactPerson),
        cell: ({ subcontractor }) => (
          <span className="flex flex-col">
            <span className="whitespace-nowrap">{bilingualText(subcontractor, 'contactName', lang) || '—'}</span>
            <span className="num self-start text-xs text-ink-2">{subcontractor.phone}</span>
          </span>
        ),
        hideBelow: 'sm',
      },
      {
        key: 'registration',
        header: tr(m.registration),
        // Commercial registration number and, under it, whether certificates carry VAT.
        cell: ({ subcontractor }) => (
          <span className="flex flex-col items-start gap-1">
            {subcontractor.cr ? <span className="num text-[13px]">{subcontractor.cr}</span> : <span className="text-ink-3">—</span>}
            {subcontractor.vatRegistered ? (
              <Badge tone="info" size="sm">
                {tr(m.vatRegisteredShort)}
              </Badge>
            ) : (
              <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.notVatRegistered)}</span>
            )}
          </span>
        ),
        sortValue: ({ subcontractor }) => Number(subcontractor.vatRegistered),
        // Secondary details: they give way first when the table is narrow (sidebar open on a laptop).
        hideBelowWidth: 1024,
      },
      {
        key: 'orders',
        header: tr(m.workOrders),
        align: 'end',
        cell: ({ orders, openOrders }) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <span className="num">{orders}</span>
            {openOrders > 0 ? <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.openCount, { n: openOrders })}</span> : null}
          </span>
        ),
        sortValue: ({ orders }) => orders,
        // Directory totals follow the search box.
        footer: (shown) => <span className="num">{shown.reduce((sum, row) => sum + row.orders, 0)}</span>,
      },
      {
        key: 'value',
        header: tr(m.valueOmr),
        align: 'end',
        // Value of their work orders and, under it, the retention still held from them.
        cell: ({ value, retentionBalance }) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={value} plain />
            <span className="text-xs whitespace-nowrap text-ink-2">
              {tr(m.retentionShort)} <Money value={retentionBalance} plain />
            </span>
          </span>
        ),
        sortValue: ({ value }) => value,
        footer: (shown) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={shown.reduce((sum, row) => sum + row.value, 0)} plain />
            <span className="text-xs font-normal whitespace-nowrap text-ink-2">
              {tr(m.retentionShort)} <Money value={shown.reduce((sum, row) => sum + row.retentionBalance, 0)} plain />
            </span>
          </span>
        ),
        hideBelow: 'md',
      },
      {
        key: 'balance',
        header: tr(m.balancePayable),
        align: 'end',
        cell: ({ balance }) => <Money value={balance} plain strong={balance > 0} />,
        sortValue: ({ balance }) => balance,
        footer: (shown) => <Money value={shown.reduce((sum, row) => sum + row.balance, 0)} plain />,
      },
      ...(permissions.canManageSubcontracts
        ? ([
            {
              key: 'actions',
              header: tr(common.actions),
              cell: ({ subcontractor }) => (
                <IconButton
                  size="sm"
                  icon={Pencil}
                  label={tr(m.editSubcontractorN, { name: L(subcontractor) })}
                  onClick={() => setDialog({ kind: 'subcontractor', subcontractorId: subcontractor.id })}
                />
              ),
            },
          ] satisfies Column<SubcontractorRollup>[])
        : []),
    ],
    [tr, L, lang, permissions.canManageSubcontracts],
  );

  /* ---------------------------------- page ---------------------------------- */
  const tabs: TabItem<SubcontractTab>[] = [
    { id: 'orders', label: tr(m.tabOrders), icon: FileStack, badge: scoped.length, testId: 'subcontracts-tab-orders' },
    { id: 'directory', label: tr(m.tabDirectory), icon: Contact, badge: data.subcontractors.length, testId: 'subcontracts-tab-directory' },
  ];

  const headerActions = permissions.canManageSubcontracts ? (
    <>
      <Button icon={Plus} onClick={() => setDialog({ kind: 'subcontractor' })} data-testid="add-subcontractor">
        {tr(m.addSubcontractor)}
      </Button>
      <Button variant="primary" icon={Plus} onClick={() => setParams({ new: '1' })} data-testid="new-work-order">
        {tr(m.newWorkOrder)}
      </Button>
    </>
  ) : undefined;

  const filtering = Boolean(query.trim() || statusFilter || projectFilter || subFilter);

  return (
    <>
      <PageHeader title={tr(m.subcontractsTitle)} subtitle={tr(m.subcontractsSubtitle)} actions={headerActions} />

      <div className="flex flex-col gap-4">
        <ProjectFilter projects={projects} value={projectFilter?.id ?? ''} onChange={(value) => setParams({ project: value || null })} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(m.kpiOpenOrders)}
            value={open.length}
            icon={Handshake}
            hint={tr(m.kpiOpenOrdersHint, { amount: money(open.reduce((sum, summary) => sum + summary.value, 0)) })}
            onClick={() => setParams({ tab: null, status: null })}
          />
          <StatTile
            label={tr(m.kpiCertified)}
            value={<Money value={kpis.certified} />}
            icon={BadgeCheck}
            hint={tr(m.kpiCertifiedHint, { pct: formatPct(ratioPct(kpis.certified, kpis.value)) })}
          />
          <StatTile
            label={tr(m.kpiRetention)}
            value={<Money value={kpis.retentionBalance} />}
            icon={Vault}
            hint={tr(m.kpiRetentionHint)}
            {...(permissions.canSeeBilling ? { to: path(projectFilter ? `retention?project=${encodeURIComponent(projectFilter.id)}` : 'retention') } : {})}
          />
          <StatTile
            label={tr(m.kpiPayable)}
            value={<Money value={kpis.balance} />}
            icon={Wallet}
            tone={kpis.balance > 0 ? 'warn' : 'good'}
            hint={kpis.unpaidCertificates > 0 ? counted(kpis.unpaidCertificates, m.kpiUnpaidOne, m.kpiUnpaid) : tr(m.kpiAllPaid)}
          />
        </div>

        <Tabs label={tr(m.subcontractTabs)} tabs={tabs} value={tab} onChange={(next) => setParams({ tab: next === 'orders' ? null : next })} />

        {tab === 'orders' ? (
          <DataTable
            caption={tr(m.tabOrders)}
            columns={orderColumns}
            rows={visible}
            rowKey={(summary) => summary.order.id}
            onRowClick={(summary) => openOrder(summary.order.id)}
            initialSort={{ key: 'number', dir: 'desc' }}
            pageSize={15}
            toolbar={
              <>
                <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchOrders)} aria-label={tr(m.searchOrders)} className="w-full sm:w-72" />
                <Select
                  className="w-full sm:w-48"
                  aria-label={tr(m.filterStatus)}
                  value={statusFilter}
                  onChange={(value) => setParams({ status: value || null })}
                  options={[{ value: '', label: tr(m.allStatuses) }, ...SUBCONTRACT_STATUSES.map((value) => ({ value, label: tr(subcontractStatusLabels[value]) }))]}
                />
                {subFilter ? (
                  <span className="inline-flex h-9 max-w-full items-center gap-1 rounded-md border border-line bg-canvas ps-3 pe-1 text-sm text-ink">
                    <span className="truncate">{L(subFilter)}</span>
                    <IconButton size="sm" icon={X} label={tr(m.clearSubcontractorFilter)} onClick={() => setParams({ sub: null })} />
                  </span>
                ) : null}
              </>
            }
            empty={
              all.length === 0 ? (
                <EmptyState
                  icon={Handshake}
                  title={tr(m.noOrdersTitle)}
                  description={permissions.canManageSubcontracts ? tr(m.noOrdersBody) : tr(m.noOrdersBodyReadOnly)}
                  action={
                    permissions.canManageSubcontracts ? (
                      <Button size="sm" icon={Plus} onClick={() => setParams({ new: '1' })}>
                        {tr(m.newWorkOrder)}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <EmptyState
                  icon={Handshake}
                  title={tr(m.noOrdersMatch)}
                  action={
                    filtering ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          setQuery('');
                          setParams({ status: null, project: null, sub: null });
                        }}
                      >
                        {tr(m.showAll)}
                      </Button>
                    ) : undefined
                  }
                />
              )
            }
            csv={{
              filename: `${tr(m.ordersCsv)}-${lang}.csv`,
              headers: [
                tr(m.workOrderNo),
                tr(m.orderDate),
                tr(m.projectCode),
                tr(vocab.project),
                tr(vocab.subcontractor),
                tr(m.scopeOfWork),
                tr(vocab.boqItem),
                tr(m.valueOmr),
                tr(m.retentionPct),
                tr(vocab.progress),
                tr(m.certifiedOmr),
                tr(vocab.retentionHeld),
                tr(common.paid),
                tr(m.balancePayable),
                tr(common.status),
              ],
              row: ({ order, project, subcontractor, value, certified, retentionBalance, paid, balance }) => [
                order.number,
                order.date,
                project?.code ?? '',
                project ? L(project) : '',
                subcontractor ? L(subcontractor) : '',
                L(order, 'scope'),
                order.boqItemId ? (boqItems.get(order.boqItemId)?.code ?? '') : '',
                formatAmount(value, { grouping: false }),
                order.retentionPct,
                order.progressPct,
                formatAmount(certified, { grouping: false }),
                formatAmount(retentionBalance, { grouping: false }),
                formatAmount(paid, { grouping: false }),
                formatAmount(balance, { grouping: false }),
                tr(subcontractStatusLabels[order.status]),
              ],
            }}
          />
        ) : (
          <DataTable
            caption={tr(m.tabDirectory)}
            columns={directoryColumns}
            rows={rollups.filter(({ subcontractor }) =>
              matchesSearch(
                `${subcontractor.name_ar} ${subcontractor.name_en} ${subcontractor.trade_ar} ${subcontractor.trade_en} ${subcontractor.contactName ?? ''} ${subcontractor.contactName_en ?? ''} ${subcontractor.phone} ${subcontractor.cr ?? ''}`,
                directoryQuery,
              ),
            )}
            rowKey={(row) => row.subcontractor.id}
            onRowClick={(row) => setParams({ tab: null, sub: row.subcontractor.id, status: null })}
            initialSort={{ key: 'name', dir: 'asc' }}
            pageSize={15}
            toolbar={
              <SearchInput
                value={directoryQuery}
                onChange={setDirectoryQuery}
                placeholder={tr(m.searchSubcontractors)}
                aria-label={tr(m.searchSubcontractors)}
                className="w-full sm:w-72"
              />
            }
            empty={
              <EmptyState
                icon={Contact}
                title={data.subcontractors.length === 0 ? tr(m.noSubcontractorsTitle) : tr(m.noSubcontractorsMatch)}
                description={data.subcontractors.length === 0 && permissions.canManageSubcontracts ? tr(m.noSubcontractorsBody) : undefined}
                action={
                  data.subcontractors.length === 0 && permissions.canManageSubcontracts ? (
                    <Button size="sm" icon={Plus} onClick={() => setDialog({ kind: 'subcontractor' })}>
                      {tr(m.addSubcontractor)}
                    </Button>
                  ) : undefined
                }
              />
            }
            csv={{
              filename: `${tr(m.directoryCsv)}-${lang}.csv`,
              headers: [
                tr(m.companyName),
                tr(m.specialty),
                tr(m.contactPerson),
                tr(common.phone),
                tr(common.crNo),
                tr(m.vatRegisteredShort),
                tr(common.status),
                tr(m.workOrders),
                tr(m.valueOmr),
                tr(m.certifiedOmr),
                tr(vocab.retentionHeld),
                tr(m.balancePayable),
              ],
              row: ({ subcontractor, orders, value, certified, retentionBalance, balance }) => [
                L(subcontractor),
                L(subcontractor, 'trade'),
                bilingualText(subcontractor, 'contactName', lang),
                subcontractor.phone,
                subcontractor.cr ?? '',
                tr(subcontractor.vatRegistered ? common.yes : common.no),
                tr(subcontractor.active ? common.active : m.inactive),
                orders,
                formatAmount(value, { grouping: false }),
                formatAmount(certified, { grouping: false }),
                formatAmount(retentionBalance, { grouping: false }),
                formatAmount(balance, { grouping: false }),
              ],
            }}
          />
        )}
      </div>

      {creating ? (
        <SubcontractFormModal
          onClose={() => setParams({ new: null })}
          defaultProjectId={projectFilter?.id}
          defaultSubcontractorId={subFilter?.id}
          onCreated={(order) => setParams({ new: null, order: order.id, tab: null })}
        />
      ) : null}
      {dialog?.kind === 'subcontractor' ? <SubcontractorFormModal onClose={() => setDialog(null)} subcontractorId={dialog.subcontractorId} /> : null}
      {selected ? (
        <SubcontractDrawer
          key={selected.id}
          orderId={selected.id}
          onClose={closeOrder}
          {...(startWith?.orderId === selected.id ? { start: startWith.action } : {})}
        />
      ) : null}
    </>
  );
}
