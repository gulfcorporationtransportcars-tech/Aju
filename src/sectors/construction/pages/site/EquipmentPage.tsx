/**
 * Equipment and machinery: the allocation board (which machine is on which site, since when, days and accrued
 * cost), the equipment register, the allocation history with totals per project and the utilisation of every
 * machine. The manager allocates and approves; the site engineer requests and releases; releasing posts
 * days × daily rate to the project's job cost.
 */
import { useMemo, useState } from 'react';
import { CircleCheck, HardHat, History, Hourglass, LayoutGrid, ListChecks, Plus, Wallet } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Button, ConfirmDialog, Money, PageHeader, StatTile, Tabs, useToast, type TabItem } from '@/core/ui';
import {
  approveEquipmentRequest,
  equipmentAllocationRows,
  equipmentUtilisation,
  errorMessage,
  setEquipmentStatus,
  useConstruction,
  type Equipment,
} from '@/sectors/construction/data';
import { AllocateDialog, RejectRequestDialog, ReleaseDialog } from './components/AllocationDialogs';
import { ProjectFilter } from './components/bits';
import { EquipmentBoard, type EquipmentActions } from './components/EquipmentBoard';
import { EquipmentDrawer } from './components/EquipmentDrawer';
import { EquipmentFormModal } from './components/EquipmentFormModal';
import { AllocationHistory, EquipmentRegister } from './components/EquipmentTables';
import { useCounted, usePermissions, useUrlState } from './hooks';
import { parseEquipmentTab, sortProjects, type EquipmentTab } from './lib';
import { m } from './messages';

type Dialog =
  | { kind: 'allocate'; equipmentId?: string }
  | { kind: 'equipment'; equipmentId?: string }
  | { kind: 'release'; allocationId: string }
  | { kind: 'reject'; allocationId: string }
  | { kind: 'approve'; allocationId: string }
  | null;

export default function EquipmentPage() {
  const { tr, L, date, money } = useI18n();
  const toast = useToast();
  const data = useConstruction();
  const permissions = usePermissions();
  const counted = useCounted();
  const [params, setParams] = useUrlState();
  const [dialog, setDialog] = useState<Dialog>(null);
  useDocumentTitle(tr(m.equipmentTitle));

  const tab = parseEquipmentTab(params.get('tab'));
  const projectParam = params.get('project');
  const projectFilter = data.projects.find((project) => project.id === projectParam || project.code === projectParam);
  const machineParam = params.get('machine');
  const selectedMachine = machineParam ? data.equipment.find((machine) => machine.id === machineParam || machine.code === machineParam) : undefined;

  /* --------------------------------- figures -------------------------------- */
  const allRows = useMemo(() => equipmentAllocationRows(data), [data]);
  const scoped = useMemo(() => (projectFilter ? allRows.filter((row) => row.allocation.projectId === projectFilter.id) : allRows), [allRows, projectFilter]);
  const onSite = useMemo(() => scoped.filter((row) => row.allocation.status === 'active'), [scoped]);
  const requests = useMemo(
    () => scoped.filter((row) => row.allocation.status === 'requested').sort((a, b) => a.allocation.from.localeCompare(b.allocation.from)),
    [scoped],
  );
  const utilisation = useMemo(() => equipmentUtilisation(data), [data]);
  const boqItems = useMemo(() => new Map(data.boqItems.map((item) => [item.id, item])), [data.boqItems]);
  const fleet = useMemo(() => data.equipment.filter((machine) => machine.active), [data.equipment]);
  const idle = useMemo(() => fleet.filter((machine) => machine.status !== 'allocated'), [fleet]);
  const available = idle.filter((machine) => machine.status === 'available').length;
  const inMaintenance = idle.length - available;
  const accrued = onSite.reduce((sum, row) => sum + row.costToDate, 0);
  const projects = useMemo(() => {
    const used = new Set(data.equipmentAllocations.map((allocation) => allocation.projectId));
    return sortProjects(data.projects.filter((project) => project.status === 'active' || used.has(project.id)));
  }, [data.projects, data.equipmentAllocations]);

  /* --------------------------------- actions -------------------------------- */
  const actions: EquipmentActions = {
    openMachine: (equipmentId) => setParams({ machine: equipmentId }, { push: true }),
    allocate: (equipmentId) => setDialog({ kind: 'allocate', ...(equipmentId ? { equipmentId } : {}) }),
    release: (allocationId) => setDialog({ kind: 'release', allocationId }),
    approve: (allocationId) => setDialog({ kind: 'approve', allocationId }),
    reject: (allocationId) => setDialog({ kind: 'reject', allocationId }),
    toggleMaintenance: (machine: Equipment) => {
      const toMaintenance = machine.status !== 'maintenance';
      const result = setEquipmentStatus(machine.id, toMaintenance ? 'maintenance' : 'available');
      if (result.ok) toast.success(tr(toMaintenance ? m.sentToMaintenance : m.backInService, { code: machine.code }));
      else toast.error(tr(errorMessage(result.error)));
    },
  };

  const approving = dialog?.kind === 'approve' ? allRows.find((row) => row.allocation.id === dialog.allocationId) : undefined;
  const confirmApprove = () => {
    if (!approving) return;
    const result = approveEquipmentRequest(approving.allocation.id);
    setDialog(null);
    if (result.ok) toast.success(tr(m.requestApproved, { number: result.value.number }), { description: tr(m.requestApprovedHint, { code: approving.equipment?.code ?? '' }) });
    else toast.error(tr(errorMessage(result.error)));
  };

  const tabs: TabItem<EquipmentTab>[] = [
    { id: 'board', label: tr(m.tabBoard), icon: LayoutGrid, badge: onSite.length, testId: 'equipment-tab-board' },
    { id: 'register', label: tr(m.tabRegister), icon: ListChecks, badge: data.equipment.length, testId: 'equipment-tab-register' },
    { id: 'history', label: tr(m.tabHistory), icon: History, badge: scoped.length, testId: 'equipment-tab-history' },
  ];

  const headerActions =
    permissions.canManageEquipment || permissions.canRequestEquipment ? (
      <>
        {permissions.canManageEquipment ? (
          <Button icon={Plus} onClick={() => setDialog({ kind: 'equipment' })} data-testid="add-equipment">
            {tr(m.addEquipment)}
          </Button>
        ) : null}
        <Button variant="primary" icon={HardHat} onClick={() => actions.allocate()} data-testid="allocate-equipment">
          {permissions.canManageEquipment ? tr(m.allocateEquipment) : tr(m.requestEquipment)}
        </Button>
      </>
    ) : undefined;

  return (
    <>
      <PageHeader title={tr(m.equipmentTitle)} subtitle={tr(m.equipmentSubtitle)} actions={headerActions} />

      <div className="flex flex-col gap-4">
        <ProjectFilter projects={projects} value={projectFilter?.id ?? ''} onChange={(value) => setParams({ project: value || null })} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={projectFilter ? tr(m.kpiOnThisSite) : tr(m.kpiOnSite)}
            value={onSite.length}
            icon={HardHat}
            hint={tr(m.kpiOnSiteHint, { n: fleet.length })}
            onClick={() => setParams({ tab: null })}
          />
          <StatTile
            label={tr(m.kpiAvailable)}
            value={available}
            icon={CircleCheck}
            tone={available > 0 ? 'good' : 'neutral'}
            hint={inMaintenance > 0 ? counted(inMaintenance, m.kpiMaintenanceOne, m.kpiMaintenance) : tr(m.kpiNoMaintenance)}
          />
          <StatTile label={tr(m.kpiAccrued)} value={<Money value={accrued} />} icon={Wallet} hint={tr(m.kpiAccruedHint)} />
          <StatTile
            label={tr(m.kpiRequests)}
            value={requests.length}
            icon={Hourglass}
            tone={requests.length > 0 ? 'warn' : 'neutral'}
            hint={requests.length > 0 ? (permissions.canManageEquipment ? tr(m.kpiRequestsHintManager) : tr(m.kpiRequestsHint)) : tr(m.kpiNoRequests)}
            {...(requests.length > 0 ? { onClick: () => setParams({ tab: null }) } : {})}
          />
        </div>

        <Tabs label={tr(m.equipmentTabs)} tabs={tabs} value={tab} onChange={(next) => setParams({ tab: next === 'board' ? null : next })} />

        {tab === 'board' ? (
          <EquipmentBoard onSite={onSite} requests={requests} idle={idle} utilisation={utilisation} boqItems={boqItems} actions={actions} />
        ) : tab === 'register' ? (
          <EquipmentRegister
            equipment={data.equipment}
            utilisation={utilisation}
            actions={{ ...actions, edit: (equipmentId) => setDialog({ kind: 'equipment', equipmentId }), add: () => setDialog({ kind: 'equipment' }) }}
          />
        ) : (
          <AllocationHistory rows={scoped} boqItems={boqItems} onOpenMachine={actions.openMachine} />
        )}
      </div>

      {selectedMachine ? (
        <EquipmentDrawer
          key={selectedMachine.id}
          equipmentId={selectedMachine.id}
          onClose={() => setParams({ machine: null })}
          onEdit={(equipmentId) => setDialog({ kind: 'equipment', equipmentId })}
          onAllocate={(equipmentId) => setDialog({ kind: 'allocate', equipmentId })}
          onRelease={(allocationId) => setDialog({ kind: 'release', allocationId })}
        />
      ) : null}
      {dialog?.kind === 'allocate' ? (
        <AllocateDialog onClose={() => setDialog(null)} defaultEquipmentId={dialog.equipmentId} defaultProjectId={projectFilter?.id} />
      ) : null}
      {dialog?.kind === 'equipment' ? <EquipmentFormModal onClose={() => setDialog(null)} equipmentId={dialog.equipmentId} /> : null}
      {dialog?.kind === 'release' ? <ReleaseDialog allocationId={dialog.allocationId} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'reject' ? <RejectRequestDialog allocationId={dialog.allocationId} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog
        open={Boolean(approving)}
        title={tr(m.approveRequestTitle, { number: approving?.allocation.number ?? '' })}
        message={
          approving
            ? tr(m.approveRequestBody, {
                machine: `${approving.equipment?.code ?? ''} ${approving.equipment ? L(approving.equipment) : ''}`,
                project: approving.project?.code ?? '',
                date: date(approving.allocation.from),
                rate: money(approving.allocation.dailyRate),
              })
            : undefined
        }
        confirmLabel={tr(m.approveRequest)}
        onConfirm={confirmApprove}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
