/**
 * Centralised employee & user management: the directory of every account in
 * the group, with add / edit / activate / password / PIN actions, each user's
 * file, and the role & access matrix. Filters, the open file and the active
 * tab live in the address bar (`users?department=logistics&user=LG-1002`).
 */
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Ellipsis,
  FolderOpen,
  History,
  KeyRound,
  LockKeyhole,
  Pencil,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserSearch,
  UsersRound,
  UserX,
} from 'lucide-react';
import { adminSetUserActive, ROLES, useAuth, useCurrentUser, type Role, type User } from '@/core/auth';
import { getBranch } from '@/core/company';
import { formatDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import type { WorkspaceId } from '@/core/types';
import {
  Badge,
  Button,
  cn,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  EmptyState,
  IconButton,
  Modal,
  PageHeader,
  Select,
  StatTile,
  Tabs,
  useToast,
  type Column,
  type MenuItem,
} from '@/core/ui';
import { DepartmentChip } from '../shared/DepartmentChip';
import { useQueryParams } from '@/group/shared/query';
import { departmentIcon, departmentLabel, DEPARTMENTS, isWorkspaceId, workspaceName } from '../shared/departments';
import { AccessMatrix } from './AccessMatrix';
import {
  adminErrorMessage,
  countByDepartment,
  filterUsers,
  isRole,
  protectionOf,
  rolesByDepartment,
  sortUsers,
  userSearchText,
  type StatusFilter,
  type UserFilters,
} from './lib';
import { m } from './messages';
import { PasswordDialog } from './PasswordDialog';
import { PinDialog } from './PinDialog';
import { UserDrawer } from './UserDrawer';
import { UserFormDialog } from './UserFormDialog';

/** dd/mm/yyyy, the same in both languages (as on printed documents): compact enough for a second line. */
const numericDate = (value: string) => formatDate(value, 'en', 'short');

type Tab = 'directory' | 'roles';
type DialogKind = 'edit' | 'password' | 'pin' | 'toggle';

const isStatus = (value: string | null): value is Exclude<StatusFilter, ''> => value === 'active' || value === 'inactive';

function readFilters(params: URLSearchParams): UserFilters {
  const department = params.get('department');
  const role = params.get('role');
  const status = params.get('status');
  return {
    department: isWorkspaceId(department) ? department : '',
    role: isRole(role) ? role : '',
    status: isStatus(status) ? status : '',
  };
}

export default function UsersPage() {
  const { tr, L, lang, dateTime, num } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParam] = useQueryParams();
  const users = useAuth((state) => state.users);
  const me = useCurrentUser();
  useDocumentTitle(tr(m.title));

  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<{ kind: DialogKind; userId: string } | null>(null);

  const tab: Tab = params.get('tab') === 'roles' ? 'roles' : 'directory';
  const filters = useMemo(() => readFilters(params), [params]);
  const fileId = params.get('user');


  const sorted = useMemo(() => sortUsers(users), [users]);
  const rows = useMemo(() => filterUsers(sorted, filters), [sorted, filters]);
  const counts = useMemo(() => countByDepartment(users), [users]);
  const filtering = filters.department !== '' || filters.role !== '' || filters.status !== '';

  const fileUser = fileId ? users.find((user) => user.employeeId.toUpperCase() === fileId.toUpperCase()) : undefined;
  const dialogUser = dialog ? users.find((user) => user.id === dialog.userId) : undefined;
  const openDialog = (kind: DialogKind, user: User) => setDialog({ kind, userId: user.id });
  const closeDialog = () => setDialog(null);
  const openFile = useCallback((user: User) => setParam({ user: user.employeeId }), [setParam]);
  const closeFile = () => setParam({ user: '' });

  const [toggling, setToggling] = useState(false);
  const toggleActive = async () => {
    if (!dialogUser || toggling) return;
    setToggling(true);
    const result = await adminSetUserActive(dialogUser.id, !dialogUser.active);
    setToggling(false);
    closeDialog();
    if (!result.ok) {
      toast.error(tr(adminErrorMessage(result.error)));
      return;
    }
    toast.success(tr(result.value.active ? m.userActivated : m.userDeactivated, { name: L(result.value) }));
  };

  const departmentOptions = useMemo(
    () => [{ value: '', label: tr(m.allDepartments) }, ...DEPARTMENTS.map((id) => ({ value: id, label: tr(departmentLabel(id)) }))],
    [tr],
  );
  const roleOptions = useMemo(
    () => [
      { value: '', label: tr(m.allRoles) },
      ...rolesByDepartment()
        .filter(({ workspace }) => !filters.department || workspace === filters.department)
        .flatMap(({ roles }) => roles.map((role) => ({ value: role, label: tr(ROLES[role].label) }))),
    ],
    [tr, filters.department],
  );
  const statusOptions = useMemo(
    () => [
      { value: '', label: tr(m.allStatuses) },
      { value: 'active', label: tr(common.active) },
      { value: 'inactive', label: tr(common.inactive) },
    ],
    [tr],
  );

  const setDepartment = (value: string) => {
    // A role belongs to one department: drop a role filter that no longer fits.
    const keepRole = filters.role && (!value || ROLES[filters.role].workspace === value);
    setParam({ department: value, role: keepRole ? filters.role : '' });
  };

  const menuFor = useCallback(
    (user: User): MenuItem[] => {
      const protection = protectionOf(user, me?.id, users);
      return [
        { id: 'file', label: tr(m.openFile), icon: FolderOpen, onSelect: () => openFile(user) },
        { id: 'edit', label: tr(m.editUser), icon: Pencil, onSelect: () => openDialog('edit', user) },
        { separator: true },
        { id: 'password', label: tr(m.resetPassword), icon: LockKeyhole, onSelect: () => openDialog('password', user) },
        { id: 'pin', label: tr(user.pinHash ? m.changePin : m.setPin), icon: KeyRound, onSelect: () => openDialog('pin', user) },
        {
          id: 'activity',
          label: tr(m.viewActivity),
          icon: History,
          onSelect: () => navigate(path(`audit?actor=${encodeURIComponent(user.employeeId)}`)),
        },
        { separator: true },
        user.active
          ? {
              id: 'deactivate',
              label: tr(m.deactivate),
              icon: UserX,
              tone: 'danger',
              disabled: protection !== null,
              hint: protection === 'self' ? tr(m.hintOwnAccount) : protection === 'last_super_admin' ? tr(m.hintLastAdmin) : undefined,
              onSelect: () => openDialog('toggle', user),
            }
          : { id: 'activate', label: tr(m.activate), icon: UserCheck, onSelect: () => openDialog('toggle', user) },
      ];
    },
    [me?.id, users, tr, openFile, navigate, path],
  );

  // Seven two-line columns keep every fact on screen at desktop width without a sideways scroll.
  const columns = useMemo<Column<User>[]>(
    () => [
      {
        key: 'employeeId',
        header: tr(m.idAndEmail),
        cell: (user) => (
          <span className="flex flex-col items-start">
            <span className="num font-medium text-accent-ink">{user.employeeId}</span>
            <span className="num text-[13px] text-ink-2">{user.email}</span>
          </span>
        ),
        sortValue: (user) => user.employeeId,
      },
      {
        key: 'name',
        header: tr(common.name),
        cell: (user) => (
          <span className="flex max-w-64 min-w-40 flex-col">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-medium text-ink">{L(user)}</span>
              {user.id === me?.id ? (
                <Badge tone="info" size="sm" icon={false}>
                  {tr(m.you)}
                </Badge>
              ) : null}
            </span>
            {/* The name in the other language runs in its own direction, so a long one loses its end, not its
                start, to the ellipsis; `text-end` keeps it on the same edge as the name above. */}
            <span className="truncate text-end text-[13px] text-ink-2" lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'}>
              {lang === 'ar' ? user.name_en : user.name_ar}
            </span>
          </span>
        ),
        sortValue: (user) => L(user),
      },
      {
        key: 'role',
        header: tr(m.roleAndDepartment),
        cell: (user) => (
          <span className="flex flex-col items-start gap-1">
            <span className="whitespace-nowrap text-ink" title={ROLES[user.role].label[lang === 'ar' ? 'en' : 'ar']}>
              {tr(ROLES[user.role].label)}
            </span>
            <DepartmentChip department={user.workspace} size="sm" />
          </span>
        ),
        sortValue: (user) => `${DEPARTMENTS.indexOf(user.workspace)} ${tr(ROLES[user.role].label)}`,
      },
      {
        key: 'branch',
        header: tr(common.branch),
        cell: (user) => {
          const branch = getBranch(user.branchId);
          // The part of a branch name before the dash is its short name: "Muscat Branch (Branch 1)".
          return <span className="inline-block max-w-32 text-ink-2">{branch ? (branch.isHeadOffice ? tr(m.headOffice) : L(branch).split(' — ')[0]) : '—'}</span>;
        },
        sortValue: (user) => user.branchId,
      },
      {
        key: 'status',
        header: tr(m.statusAndPin),
        cell: (user) => (
          <span className="flex flex-col items-start gap-1">
            <Badge tone={user.active ? 'good' : 'neutral'} icon={user.active ? undefined : UserX}>
              {tr(user.active ? common.active : common.inactive)}
            </Badge>
            {user.pinHash ? (
              <span className="inline-flex items-center gap-1 text-[13px] whitespace-nowrap text-ink-2">
                <KeyRound className="size-3.5 shrink-0" aria-hidden="true" />
                {tr(m.pinSet)}
              </span>
            ) : (
              <span className="text-[13px] whitespace-nowrap text-ink-3">{tr(m.pinNotSet)}</span>
            )}
          </span>
        ),
        sortValue: (user) => `${user.active ? 0 : 1}${user.pinHash ? 0 : 1}`,
      },
      {
        key: 'lastLogin',
        header: tr(m.lastSignIn),
        cell: (user) => (
          <span className="flex flex-col whitespace-nowrap">
            {user.lastLoginAt ? <span className="tabular text-ink">{dateTime(user.lastLoginAt)}</span> : <span className="text-ink-3">{tr(m.neverSignedIn)}</span>}
            <span className="text-[13px] text-ink-2">
              {tr(m.createdOn)} <span className="num">{numericDate(user.createdAt)}</span>
            </span>
          </span>
        ),
        sortValue: (user) => user.lastLoginAt ?? '',
      },
      {
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: (user) => (
          <DropdownMenu
            label={tr(m.userActions, { name: L(user) })}
            trigger={<IconButton icon={Ellipsis} size="sm" label={tr(m.userActions, { name: L(user) })} data-testid={`user-menu-${user.employeeId}`} />}
            items={menuFor(user)}
          />
        ),
      },
    ],
    [tr, L, lang, dateTime, me?.id, menuFor],
  );

  const csv = useMemo(
    () => ({
      filename: 'darwas-users',
      headers: [
        tr(m.employeeId),
        tr(m.csvNameAr),
        tr(m.csvNameEn),
        tr(common.email),
        tr(common.role),
        tr(m.department),
        tr(common.branch),
        tr(common.phone),
        tr(common.status),
        tr(m.fastPin),
        tr(m.lastSignIn),
        tr(common.createdAt),
      ],
      row: (user: User) => {
        const branch = getBranch(user.branchId);
        return [
          user.employeeId,
          user.name_ar,
          user.name_en,
          user.email,
          tr(ROLES[user.role].label),
          tr(workspaceName(user.workspace)),
          branch ? L(branch) : '',
          user.phone ?? '',
          tr(user.active ? common.active : common.inactive),
          tr(user.pinHash ? common.yes : common.no),
          user.lastLoginAt ? dateTime(user.lastLoginAt) : '',
          numericDate(user.createdAt),
        ];
      },
    }),
    [tr, L, dateTime],
  );

  const showRole = (role: Role) => setParam({ tab: '', department: ROLES[role].workspace, role, status: '' });

  const tiles: { id: WorkspaceId | 'all'; label: string }[] = [
    { id: 'all', label: tr(m.allUsers) },
    ...DEPARTMENTS.map((id) => ({ id, label: tr(departmentLabel(id)) })),
  ];

  return (
    <>
      <PageHeader
        title={tr(m.title)}
        subtitle={tr(m.subtitle)}
        actions={
          <Button variant="primary" icon={UserPlus} onClick={() => setAdding(true)} data-testid="add-user">
            {tr(m.addUser)}
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {tiles.map(({ id, label }) => {
          const count = counts[id];
          const selected = tab === 'directory' && (id === 'all' ? filters.department === '' : filters.department === id);
          const tile = (
            <StatTile
              label={label}
              value={count.total}
              icon={id === 'all' ? UsersRound : departmentIcon(id)}
              hint={
                count.total === count.active
                  ? tr(m.activeOf, { active: num(count.active) })
                  : tr(m.activeInactive, { active: num(count.active), inactive: num(count.total - count.active) })
              }
              onClick={() => setParam({ tab: '', department: id === 'all' ? '' : id, role: '' })}
              className={cn('h-full', selected && 'border-accent')}
            />
          );
          return id === 'all' ? (
            <div key={id} data-testid="count-all">
              {tile}
            </div>
          ) : (
            <div key={id} data-sector={id} data-testid={`count-${id}`}>
              {tile}
            </div>
          );
        })}
      </div>

      <Tabs<Tab>
        label={tr(m.views)}
        className="mb-4"
        value={tab}
        onChange={(next) => setParam({ tab: next === 'roles' ? 'roles' : '' })}
        tabs={[
          { id: 'directory', label: tr(m.tabDirectory), icon: UsersRound, badge: users.length, testId: 'tab-directory' },
          { id: 'roles', label: tr(m.tabRoles), icon: ShieldCheck, testId: 'tab-roles' },
        ]}
      />

      {tab === 'directory' ? (
        <DataTable
          caption={tr(m.tableCaption)}
          columns={columns}
          rows={rows}
          rowKey={(user) => user.id}
          onRowClick={openFile}
          search={{ placeholder: tr(m.searchUsers), text: userSearchText }}
          pageSize={20}
          csv={csv}
          toolbar={
            <>
              <Select
                className="w-full sm:w-48"
                aria-label={tr(m.filterDepartment)}
                value={filters.department}
                onChange={setDepartment}
                options={departmentOptions}
              />
              <Select
                className="w-full sm:w-52"
                aria-label={tr(m.filterRole)}
                value={filters.role}
                onChange={(role) => setParam({ role })}
                options={roleOptions}
              />
              <Select
                className="w-full sm:w-40"
                aria-label={tr(m.filterStatus)}
                value={filters.status}
                onChange={(status) => setParam({ status })}
                options={statusOptions}
              />
              {filtering ? (
                <Button size="sm" variant="ghost" onClick={() => setParam({ department: '', role: '', status: '' })}>
                  {tr(m.clearFilters)}
                </Button>
              ) : null}
            </>
          }
          empty={
            <EmptyState
              icon={UserSearch}
              title={tr(m.noMatchTitle)}
              description={tr(m.noMatchBody)}
              action={
                <Button size="sm" onClick={() => setParam({ department: '', role: '', status: '' })}>
                  {tr(m.clearFilters)}
                </Button>
              }
            />
          }
        />
      ) : (
        <AccessMatrix users={users} onShowRole={showRole} />
      )}

      {adding ? <UserFormDialog open onClose={() => setAdding(false)} /> : null}

      {fileUser ? (
        <UserDrawer
          user={fileUser}
          open
          onClose={closeFile}
          onEdit={() => openDialog('edit', fileUser)}
          onResetPassword={() => openDialog('password', fileUser)}
          onPin={() => openDialog('pin', fileUser)}
          onToggleActive={() => openDialog('toggle', fileUser)}
          onShowMatrix={() => setParam({ user: '', tab: 'roles' })}
        />
      ) : fileId ? (
        <Modal
          open
          onClose={closeFile}
          size="sm"
          title={tr(m.userNotFoundTitle)}
          footer={
            <Button variant="primary" onClick={closeFile}>
              {tr(common.close)}
            </Button>
          }
        >
          <p className="text-sm text-ink-2">{tr(m.userNotFoundBody, { id: fileId })}</p>
        </Modal>
      ) : null}

      {dialogUser && dialog?.kind === 'edit' ? <UserFormDialog open user={dialogUser} onClose={closeDialog} /> : null}
      {dialogUser && dialog?.kind === 'password' ? <PasswordDialog open user={dialogUser} onClose={closeDialog} /> : null}
      {dialogUser && dialog?.kind === 'pin' ? <PinDialog open user={dialogUser} onClose={closeDialog} /> : null}
      {dialogUser ? (
        <ConfirmDialog
          open={dialog?.kind === 'toggle'}
          tone={dialogUser.active ? 'danger' : 'default'}
          title={tr(dialogUser.active ? m.deactivateTitle : m.activateTitle, { name: L(dialogUser) })}
          message={
            dialogUser.active
              ? tr(m.deactivateBody, { id: dialogUser.employeeId })
              : tr(m.activateBody, { id: dialogUser.employeeId, department: tr(workspaceName(dialogUser.workspace)) })
          }
          confirmLabel={tr(dialogUser.active ? m.deactivate : m.activate)}
          onCancel={closeDialog}
          onConfirm={() => void toggleActive()}
          busy={toggling}
        />
      ) : null}
    </>
  );
}
