/** Building materials & construction (S42 + S63) module entry. Placeholder home on the workspace shell — replaced by the sector build. */
import { LayoutDashboard } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { useWorkspace, WorkspaceShell, type WorkspaceNavItem, type WorkspaceRoute } from '@/core/layout';
import { EmptyState, PageHeader, Panel } from '@/core/ui';

const m = defineMessages({
  dashboard: { en: 'Dashboard', ar: 'لوحة التحكم' },
  settingUp: { en: 'This module is being set up', ar: 'هذه الوحدة قيد التجهيز' },
  settingUpHint: {
    en: 'Its screens will appear here as soon as they are ready.',
    ar: 'ستظهر شاشاتها هنا فور جاهزيتها.',
  },
});

function Home() {
  const { tr } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <>
      <PageHeader title={tr(m.dashboard)} subtitle={tr(workspace.subtitle)} />
      <Panel>
        <EmptyState icon={workspace.icon} title={tr(m.settingUp)} description={tr(m.settingUpHint)} />
      </Panel>
    </>
  );
}

const nav: WorkspaceNavItem[] = [{ to: '', label: m.dashboard, icon: LayoutDashboard }];
const routes: WorkspaceRoute[] = [{ path: '', element: <Home /> }];

export default function ConstructionApp() {
  return <WorkspaceShell workspace="construction" nav={nav} routes={routes} />;
}
