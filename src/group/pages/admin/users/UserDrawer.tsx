/** A user's file: profile, what they can sign in to and do, and their recent audit activity. */
import { useMemo } from 'react';
import { Check, History, KeyRound, LockKeyhole, Pencil, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { useAuditEntries, type AuditEntry } from '@/core/audit';
import { ROLES, useAuth, useCurrentUser, type User } from '@/core/auth';
import { getBranch } from '@/core/company';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { WORKSPACES } from '@/core/sectors';
import { Avatar, Badge, Button, Drawer, KeyValue, LinkButton } from '@/core/ui';
import { DocText } from '@/group/shared/DocText';
import { ActionBadge } from '../audit/ActionBadge';
import { countText, ENTRY_COUNT } from '../shared/count';
import { DepartmentChip, WorkspaceName } from '../shared/DepartmentChip';
import { workspaceName } from '../shared/departments';
import { areasOfRole, buildAccessMatrix, ROLE_SUMMARY } from './access';
import { accessibleWorkspaces, isOnlySuperAdmin, protectionOf } from './lib';
import { m } from './messages';

const RECENT_LIMIT = 6;
const HISTORY_LIMIT = 5;

export interface UserDrawerProps {
  user: User;
  open: boolean;
  onClose: () => void;
  onEdit: () => void;
  onResetPassword: () => void;
  onPin: () => void;
  onToggleActive: () => void;
  onShowMatrix: () => void;
}

/** The latest entries first, at most `limit`. */
function latest(entries: readonly AuditEntry[], limit: number): AuditEntry[] {
  return [...entries].sort((a, b) => b.at.localeCompare(a.at) || b.seq - a.seq).slice(0, limit);
}

function ActivityList({ entries }: { entries: readonly AuditEntry[] }) {
  const { L, dateTime } = useI18n();
  return (
    <ol className="divide-y divide-line rounded-lg border border-line">
      {entries.map((entry) => (
        <li key={entry.seq} className="flex flex-col gap-1 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <ActionBadge action={entry.action} size="sm" />
            <time className="tabular text-xs whitespace-nowrap text-ink-2" dateTime={entry.at}>
              {dateTime(entry.at)}
            </time>
          </div>
          <p className="text-[13px] text-ink" dir="auto">
            <DocText text={L(entry, 'summary')} />
          </p>
        </li>
      ))}
    </ol>
  );
}

export function UserDrawer({ user, open, onClose, onEdit, onResetPassword, onPin, onToggleActive, onShowMatrix }: UserDrawerProps) {
  const { tr, L, lang, date, dateTime } = useI18n();
  const { path } = useWorkspace();
  const me = useCurrentUser();
  const users = useAuth((state) => state.users);
  const entries = useAuditEntries();

  const { own, ownCount, history } = useMemo(() => {
    const byActor = entries.filter((entry) => entry.actorId === user.employeeId);
    const about = entries.filter((entry) => entry.entity === 'user' && entry.entityId === user.employeeId);
    return { own: latest(byActor, RECENT_LIMIT), ownCount: byActor.length, history: latest(about, HISTORY_LIMIT) };
  }, [entries, user.employeeId]);

  const matrix = useMemo(() => buildAccessMatrix(), []);
  const areas = useMemo(() => areasOfRole(user.role, matrix), [user.role, matrix]);

  const role = ROLES[user.role];
  const branch = getBranch(user.branchId);
  const protection = protectionOf(user, me?.id, users);
  const workspaces = accessibleWorkspaces(user);
  const hasPin = Boolean(user.pinHash);
  const pinSignIn = hasPin && workspaces.some((workspace) => WORKSPACES[workspace].pinLogin);
  const otherName = lang === 'ar' ? user.name_en : user.name_ar;
  const protectedText =
    protection === 'self' ? (isOnlySuperAdmin(user, users) ? m.protectedSelfOnly : m.protectedSelf) : m.protectedLastAdmin;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={tr(m.fileTitle)}
      description={<span className="num">{user.employeeId}</span>}
      footer={
        <>
          <Button icon={KeyRound} onClick={onPin} data-testid="drawer-pin">
            {tr(hasPin ? m.changePin : m.setPin)}
          </Button>
          <Button icon={LockKeyhole} onClick={onResetPassword} data-testid="drawer-reset-password">
            {tr(m.resetPassword)}
          </Button>
          <Button variant="primary" icon={Pencil} onClick={onEdit} data-testid="drawer-edit">
            {tr(common.edit)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6" data-testid="user-drawer">
        <header className="flex items-start gap-3.5">
          <Avatar name={L(user)} size="lg" />
          <div className="min-w-0 flex-1">
            {/* The file opens with focus on the name, not on the first control (which would be "Deactivate"). */}
            <h3 tabIndex={-1} data-autofocus className="text-lg font-semibold text-ink outline-none">
              {L(user)}
            </h3>
            <p className="text-end text-sm text-ink-2" lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'}>
              {otherName}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone={user.active ? 'good' : 'neutral'} icon={user.active ? undefined : UserX}>
                {tr(user.active ? common.active : common.inactive)}
              </Badge>
              <DepartmentChip department={user.workspace} />
              {user.id === me?.id ? <Badge tone="info">{tr(m.you)}</Badge> : null}
            </div>
          </div>
        </header>

        <section aria-labelledby="user-drawer-status">
          <h4 id="user-drawer-status" className="mb-3 text-sm font-semibold text-ink">
            {tr(m.accountStatus)}
          </h4>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-lg border border-line p-3.5">
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm font-medium text-ink">{tr(user.active ? m.statusActiveLine : m.statusInactiveLine)}</p>
              {protection ? (
                <p className="mt-1 flex items-start gap-1.5 text-[13px] text-ink-2">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden="true" />
                  <span>
                    <span className="font-medium text-ink">{tr(m.protectedTitle)}.</span> {tr(protectedText)}
                  </span>
                </p>
              ) : (
                <p className="mt-0.5 text-[13px] text-ink-2">{tr(user.active ? m.deactivateHint : m.activateHint)}</p>
              )}
            </div>
            <Button
              variant={user.active ? 'danger' : 'secondary'}
              icon={user.active ? UserX : UserCheck}
              disabled={user.active && protection !== null}
              onClick={onToggleActive}
              data-testid="drawer-toggle-active"
            >
              {tr(user.active ? m.deactivate : m.activate)}
            </Button>
          </div>
        </section>

        <section aria-labelledby="user-drawer-profile">
          <h4 id="user-drawer-profile" className="mb-3 text-sm font-semibold text-ink">
            {tr(m.profile)}
          </h4>
          <KeyValue
            dense
            items={[
              { label: tr(m.employeeId), value: <span className="num">{user.employeeId}</span> },
              { label: tr(common.role), value: tr(role.label) },
              { label: tr(common.email), value: <span className="num break-all whitespace-normal">{user.email}</span> },
              { label: tr(common.phone), value: user.phone ? <span className="num">{user.phone}</span> : '—' },
              { label: tr(common.branch), value: branch ? L(branch) : '—' },
              { label: tr(m.department), value: tr(workspaceName(user.workspace)) },
              { label: tr(common.createdAt), value: <span className="tabular">{date(user.createdAt)}</span> },
              {
                label: tr(m.lastSignIn),
                value: user.lastLoginAt ? <span className="tabular">{dateTime(user.lastLoginAt)}</span> : tr(m.neverSignedIn),
              },
            ]}
          />
        </section>

        <section aria-labelledby="user-drawer-access">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 id="user-drawer-access" className="text-sm font-semibold text-ink">
              {tr(m.access)}
            </h4>
            <Button size="sm" variant="ghost" onClick={onShowMatrix}>
              {tr(m.seeMatrix)}
            </Button>
          </div>
          <p className="mb-3 text-[13px] text-ink-2">{tr(ROLE_SUMMARY[user.role])}</p>
          <dl className="flex flex-col gap-3 text-sm">
            <div>
              <dt className="text-[13px] text-ink-2">{tr(m.canSignInTo)}</dt>
              <dd className="mt-1" data-testid="drawer-can-sign-in">
                {user.active ? (
                  <ul className="flex flex-col gap-1.5">
                    {workspaces.map((workspace) => (
                      <li key={workspace}>
                        <WorkspaceName workspace={workspace} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="font-medium text-ink">{tr(m.cannotSignIn)}</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-ink-2">{tr(m.signInMethods)}</dt>
              <dd className="mt-1 flex flex-col gap-0.5 font-medium text-ink">
                <span>{tr(m.methodPassword)}</span>
                {pinSignIn ? <span>{tr(m.methodPin)}</span> : null}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-ink-2">{tr(m.approvalAuthority)}</dt>
              <dd className="mt-1 font-medium text-ink">
                {tr(role.manager ? (hasPin ? m.approvalYesPin : m.approvalYesNoPin) : m.approvalNo)}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-ink-2">{tr(m.areasOfWork)}</dt>
              <dd className="mt-1.5">
                <ul className="flex flex-col gap-1.5">
                  {areas.map((area) => (
                    <li key={area.key} className="flex items-start gap-2 text-ink">
                      <Check className="mt-1 size-3.5 shrink-0 text-good" aria-hidden="true" />
                      <span>{tr(area.label)}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="user-drawer-activity">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 id="user-drawer-activity" className="text-sm font-semibold text-ink">
                {tr(m.recentActivity)}
              </h4>
              {ownCount > 0 ? <p className="text-[13px] text-ink-2">{tr(m.activityCount, { entries: countText(ownCount, ENTRY_COUNT, lang) })}</p> : null}
            </div>
            <LinkButton size="sm" icon={History} to={path(`audit?actor=${encodeURIComponent(user.employeeId)}`)}>
              {tr(m.viewAllActivity)}
            </LinkButton>
          </div>
          {own.length > 0 ? <ActivityList entries={own} /> : <p className="text-sm text-ink-2">{tr(m.recentActivityEmpty)}</p>}
        </section>

        {history.length > 0 ? (
          <section aria-labelledby="user-drawer-history">
            <h4 id="user-drawer-history" className="mb-3 text-sm font-semibold text-ink">
              {tr(m.accountHistory)}
            </h4>
            <ActivityList entries={history} />
          </section>
        ) : null}
      </div>
    </Drawer>
  );
}
