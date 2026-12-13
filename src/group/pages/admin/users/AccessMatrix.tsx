/**
 * Role & access matrix: one panel per department with its roles (what each is
 * for, how many users hold it) and a grid of what every role may do.
 */
import { useMemo } from 'react';
import { Check, Minus, ShieldCheck } from 'lucide-react';
import { ROLES, type Role, type User } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { WORKSPACES } from '@/core/sectors';
import { Alert, Badge, DataTable, Panel, type Column } from '@/core/ui';
import { DepartmentChip } from '../shared/DepartmentChip';
import { workspaceName } from '../shared/departments';
import { buildAccessMatrix, ROLE_SUMMARY, type AccessArea, type DepartmentAccess } from './access';
import { countText, ROLE_COUNT, USER_COUNT } from '../shared/count';
import { m } from './messages';

export interface AccessMatrixProps {
  users: readonly User[];
  /** Open the user list filtered to one role. */
  onShowRole: (role: Role) => void;
}

/**
 * A tick or a dash, named for screen readers on the icon itself: a visually
 * hidden label would be positioned outside the table's scrolling area.
 */
function Mark({ allowed }: { allowed: boolean }) {
  const { tr } = useI18n();
  const Icon = allowed ? Check : Minus;
  return (
    <Icon
      role="img"
      aria-label={tr(allowed ? m.allowed : m.notAllowed)}
      className={allowed ? 'inline-block size-4 text-good' : 'inline-block size-4 text-ink-3'}
      strokeWidth={allowed ? 2.5 : 2}
    />
  );
}

function DepartmentPanel({ department, holders, onShowRole }: { department: DepartmentAccess; holders: ReadonlyMap<Role, number>; onShowRole: (role: Role) => void }) {
  const { tr, lang } = useI18n();
  const { workspace, roles, areas } = department;
  const userCount = roles.reduce((sum, role) => sum + (holders.get(role) ?? 0), 0);

  const columns = useMemo<Column<AccessArea>[]>(
    () => [
      { key: 'area', header: tr(m.areaOfWork), cell: (area) => <span className="text-ink">{tr(area.label)}</span>, className: 'min-w-56' },
      ...roles.map<Column<AccessArea>>((role) => ({
        key: role,
        header: tr(ROLES[role].label),
        align: 'center',
        cell: (area) => <Mark allowed={role === 'super_admin' || area.roles.includes(role)} />,
      })),
    ],
    [roles, tr],
  );

  return (
    <Panel
      padding="none"
      title={
        <span className="flex flex-wrap items-center gap-2.5">
          <DepartmentChip department={workspace} />
          <span>{tr(workspaceName(workspace))}</span>
        </span>
      }
      subtitle={`${countText(roles.length, ROLE_COUNT, lang)}${lang === 'ar' ? '، ' : ', '}${countText(userCount, USER_COUNT, lang)}`}
    >
      <div data-testid={`access-${workspace}`}>
        <ul className="grid gap-x-8 gap-y-4 border-b border-line p-4 sm:grid-cols-2 xl:grid-cols-3">
          {roles.map((role) => {
            const count = holders.get(role) ?? 0;
            const label = tr(ROLES[role].label);
            return (
              <li key={role} className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold text-ink">{label}</span>
                  {ROLES[role].manager ? (
                    <Badge tone="accent" icon={ShieldCheck} size="sm">
                      {tr(m.approver)}
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[13px] text-ink-2">{tr(ROLE_SUMMARY[role])}</p>
                {count > 0 ? (
                  <button
                    type="button"
                    onClick={() => onShowRole(role)}
                    aria-label={tr(m.showUsersOfRole, { role: label })}
                    className="mt-1 rounded-sm text-[13px] font-medium text-accent-ink underline-offset-2 hover:underline"
                  >
                    {countText(count, USER_COUNT, lang)}
                  </button>
                ) : (
                  <p className="mt-1 text-[13px] text-ink-3">{countText(0, USER_COUNT, lang)}</p>
                )}
              </li>
            );
          })}
        </ul>
        <DataTable
          bare
          dense
          pageSize={0}
          caption={tr(m.matrixCaption, { department: tr(workspaceName(workspace)) })}
          columns={columns}
          rows={areas}
          rowKey={(area) => area.key}
        />
        {workspace === 'group' || WORKSPACES[workspace].pinLogin ? (
          <p className="border-t border-line px-4 py-3 text-[13px] text-ink-2">{tr(workspace === 'group' ? m.groupOnlyNote : m.pinSignInNote)}</p>
        ) : null}
      </div>
    </Panel>
  );
}

export function AccessMatrix({ users, onShowRole }: AccessMatrixProps) {
  const { tr } = useI18n();
  const matrix = useMemo(() => buildAccessMatrix(), []);
  const holders = useMemo(() => {
    const counts = new Map<Role, number>();
    for (const user of users) counts.set(user.role, (counts.get(user.role) ?? 0) + 1);
    return counts;
  }, [users]);

  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info">{tr(m.matrixIntro)}</Alert>
      {matrix.map((department) => (
        <DepartmentPanel key={department.workspace} department={department} holders={holders} onShowRole={onShowRole} />
      ))}
    </div>
  );
}
