/**
 * Branches and floor plan: the branch list (Branch 1, South Al Mawaleh, is pre-configured) with add / edit, the
 * branch this device works in, activation; the floor-plan editor of the device's branch; and whether menu
 * prices include VAT.
 *
 * `#floor-plan` and `#tax` in the address scroll to those panels (the menu screen links to `#tax`).
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowLeftRight, CircleCheck, CirclePause, MonitorSmartphone, MoreHorizontal, Pencil, Plus, Power } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { scrollToInPage } from '@/core/lib/scroll';
import { Alert, Badge, Button, ConfirmDialog, DataTable, DropdownMenu, IconButton, PageHeader, Panel, useToast, type Column } from '@/core/ui';
import { errorMessage, openOrders, setActiveBranch, updateBranch, useRestaurant, type BranchConfig, type BranchError } from '@/sectors/restaurant/data';
import { BranchFormModal } from './components/BranchFormModal';
import { FloorPlanEditor } from './components/FloorPlanEditor';
import { TaxDisplayPanel } from './components/TaxDisplayPanel';
import { countText } from './components/shared';
import { COUNTS, br, m } from './messages';

type Pending = { kind: 'switch' | 'deactivate'; branch: BranchConfig };

export default function BranchesPage() {
  const { tr, L, lang } = useI18n();
  useDocumentTitle(tr(br.title));
  const toast = useToast();
  const location = useLocation();
  const data = useRestaurant();
  const branches = data.branches;
  const activeId = data.activeBranchId;
  const active = branches.find((branch) => branch.id === activeId);

  const [form, setForm] = useState<{ branch: BranchConfig | null } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [refusal, setRefusal] = useState<BranchError | null>(null);

  // `#tax` / `#floor-plan`: bring the panel into view once the page is drawn.
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id !== 'tax' && id !== 'floor-plan') return;
    const frame = requestAnimationFrame(() => scrollToInPage(document.getElementById(id)));
    return () => cancelAnimationFrame(frame);
  }, [location.hash]);

  const openByBranch = useMemo(() => {
    const counts = new Map<string, number>();
    for (const order of data.orders) if (order.status === 'open') counts.set(order.branchId, (counts.get(order.branchId) ?? 0) + 1);
    return counts;
  }, [data.orders]);
  const occupied = useMemo(() => {
    const tables = new Map<string, number>();
    for (const order of openOrders(data, undefined, activeId)) if (order.tableId) tables.set(order.tableId, (tables.get(order.tableId) ?? 0) + 1);
    return tables;
  }, [data, activeId]);
  const takenIds = useMemo(() => new Set(branches.flatMap((branch) => branch.tables.map((table) => table.id))), [branches]);

  const confirm = () => {
    if (!pending) return;
    const { kind, branch } = pending;
    setPending(null);
    const result = kind === 'switch' ? setActiveBranch(branch.id) : updateBranch(branch.id, { active: false });
    if (!result.ok) return setRefusal(result.error);
    setRefusal(null);
    toast.success(tr(kind === 'switch' ? br.setActiveDone : br.deactivated, { name: L(result.value) }));
  };

  const activate = (branch: BranchConfig) => {
    const result = updateBranch(branch.id, { active: true });
    if (!result.ok) return setRefusal(result.error);
    setRefusal(null);
    toast.success(tr(br.activated, { name: L(result.value) }));
  };

  const otherName = (branch: BranchConfig) => (lang === 'ar' ? branch.name_en : branch.name_ar);

  const columns: Column<BranchConfig>[] = [
    {
      key: 'name',
      header: tr(br.colBranch),
      cell: (branch) => (
        <div className="flex min-w-44 flex-col">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{L(branch)}</span>
            {branch.id === activeId ? (
              <Badge size="sm" tone="accent" icon={MonitorSmartphone}>
                {tr(br.thisDevice)}
              </Badge>
            ) : null}
          </span>
          <span className="text-[13px] text-ink-2" lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'}>
            {otherName(branch)}
          </span>
        </div>
      ),
      sortValue: (branch) => L(branch),
    },
    { key: 'code', header: tr(br.colCode), cell: (branch) => <span className="num whitespace-nowrap text-ink-2">{branch.id}</span>, sortValue: (branch) => branch.id, hideBelowWidth: 768 },
    { key: 'address', header: tr(br.colAddress), cell: (branch) => <span className="text-ink-2">{L(branch, 'address') || '—'}</span>, hideBelowWidth: 1152 },
    { key: 'licence', header: tr(br.colLicence), cell: (branch) => <span className="num whitespace-nowrap">{branch.licenseNo}</span>, sortValue: (branch) => branch.licenseNo },
    { key: 'activity', header: tr(br.colActivity), cell: (branch) => <span className="num">{branch.activityCode || '—'}</span>, hideBelowWidth: 896 },
    {
      key: 'tables',
      header: tr(br.colTables),
      cell: (branch) => (
        <span className="flex flex-col text-[13px]">
          <span>{countText(branch.tables.length, COUNTS.tables, lang)}</span>
          <span className="text-ink-2">{countText(branch.tables.reduce((sum, table) => sum + table.seats, 0), COUNTS.seats, lang)}</span>
        </span>
      ),
      sortValue: (branch) => branch.tables.length,
      hideBelowWidth: 640,
    },
    {
      key: 'status',
      header: tr(br.colStatus),
      cell: (branch) => (
        <span className="flex flex-col items-start gap-1">
          {branch.active ? (
            <Badge tone="good" icon={CircleCheck}>
              {tr(br.active)}
            </Badge>
          ) : (
            <Badge icon={CirclePause}>{tr(m.inactive)}</Badge>
          )}
          {openByBranch.get(branch.id) ? <span className="text-xs text-ink-2">{tr(br.openOrders, { n: countText(openByBranch.get(branch.id)!, COUNTS.orders, lang) })}</span> : null}
        </span>
      ),
      sortValue: (branch) => (branch.active ? 0 : 1),
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      cell: (branch) => {
        const isActive = branch.id === activeId;
        return (
          <DropdownMenu
            label={tr(br.branchActions, { name: L(branch) })}
            align="end"
            trigger={<IconButton icon={MoreHorizontal} label={tr(br.branchActions, { name: L(branch) })} data-testid={`branch-actions-${branch.id}`} />}
            items={[
              { id: 'edit', label: tr(br.edit), icon: Pencil, onSelect: () => setForm({ branch }), testId: 'branch-edit' },
              {
                id: 'switch',
                label: tr(br.setActive),
                icon: ArrowLeftRight,
                disabled: isActive || !branch.active,
                hint: isActive ? tr(br.inUse) : !branch.active ? tr(m.inactive) : undefined,
                onSelect: () => setPending({ kind: 'switch', branch }),
                testId: 'branch-switch',
              },
              { separator: true },
              branch.active
                ? {
                    id: 'deactivate',
                    label: tr(br.deactivate),
                    icon: Power,
                    tone: 'danger',
                    disabled: isActive,
                    hint: isActive ? tr(br.inUse) : undefined,
                    onSelect: () => setPending({ kind: 'deactivate', branch }),
                    testId: 'branch-deactivate',
                  }
                : { id: 'activate', label: tr(br.activate), icon: Power, onSelect: () => activate(branch), testId: 'branch-activate' },
            ]}
          />
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(br.title)}
        subtitle={tr(br.subtitle)}
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setForm({ branch: null })} data-testid="branch-add">
            {tr(br.addBranch)}
          </Button>
        }
      />

      <div className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

        <Panel title={tr(br.listTitle)} subtitle={countText(branches.length, COUNTS.branches, lang)} padding="none">
          <DataTable
            bare
            caption={tr(br.listTitle)}
            columns={columns}
            rows={branches}
            rowKey={(branch) => branch.id}
            onRowClick={(branch) => setForm({ branch })}
            rowClassName={(branch) => (branch.active ? undefined : 'opacity-70')}
            pageSize={0}
          />
        </Panel>

        {active ? <FloorPlanEditor key={active.id} branch={active} takenIds={takenIds} occupied={occupied} /> : null}

        <TaxDisplayPanel openBills={openByBranch.get(activeId) ?? 0} />
      </div>

      {form ? <BranchFormModal key={form.branch?.id ?? 'new'} branch={form.branch} open onClose={() => setForm(null)} /> : null}
      <ConfirmDialog
        open={pending !== null}
        tone={pending?.kind === 'deactivate' ? 'danger' : 'default'}
        title={pending ? tr(pending.kind === 'switch' ? br.setActiveTitle : br.deactivateTitle, { name: L(pending.branch) }) : ''}
        message={
          pending
            ? pending.kind === 'switch'
              ? tr(br.setActiveBody, { name: L(pending.branch), current: active ? L(active) : '' })
              : tr(br.deactivateBody)
            : undefined
        }
        confirmLabel={pending?.kind === 'deactivate' ? tr(br.deactivate) : tr(br.setActiveConfirm)}
        onCancel={() => setPending(null)}
        onConfirm={confirm}
      />
    </>
  );
}
