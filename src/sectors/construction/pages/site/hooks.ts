/** Shared hooks of the site-operations module: permissions, user names, counted phrases and address-bar state. */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hasRole, isManager, useAuth, useCurrentUser, type Role } from '@/core/auth';
import { arabicDays } from '@/core/date';
import { useI18n, type Msg } from '@/core/i18n';
import { liveSearchParams } from '@/core/lib/query';
import { CAN } from '@/sectors/construction/data';

/** What the signed-in role may do on these screens — the same role lists the store actions enforce. */
export interface SitePermissions {
  /** Write and amend daily site reports (manager, site engineer). */
  canLog: boolean;
  /** Ask for a machine and release it from site (manager, site engineer). */
  canRequestEquipment: boolean;
  /** Equipment register, direct allocation, approving and rejecting requests (manager). */
  canManageEquipment: boolean;
  /** Subcontractors, work orders, certificates and their payments (manager, QS). */
  canManageSubcontracts: boolean;
  /** Update the progress of a subcontract (manager, QS, site engineer). */
  canUpdateSubcontractProgress: boolean;
  /** Open the progress-billing screens (manager, QS) — for the link to the retention ledger. */
  canSeeBilling: boolean;
  /** Department manager or the owner. */
  isManager: boolean;
  employeeId: string;
  role: Role | null;
}

export function usePermissions(): SitePermissions {
  const user = useCurrentUser();
  return useMemo(
    () => ({
      canLog: hasRole(user, CAN.siteLog),
      canRequestEquipment: hasRole(user, CAN.requestEquipment),
      canManageEquipment: hasRole(user, CAN.manageEquipment),
      canManageSubcontracts: hasRole(user, CAN.manageSubcontracts),
      canUpdateSubcontractProgress: hasRole(user, CAN.subcontractProgress),
      canSeeBilling: hasRole(user, CAN.billing),
      isManager: isManager(user),
      employeeId: user?.employeeId ?? '',
      role: user?.role ?? null,
    }),
    [user],
  );
}

/** Resolve the employee id stored on a document to that person's name in the current language. */
export function useUserName(): (employeeId: string | null | undefined) => string {
  const { L } = useI18n();
  const users = useAuth((state) => state.users);
  return useCallback(
    (employeeId) => {
      if (!employeeId) return '—';
      const user = users.find((candidate) => candidate.employeeId === employeeId || candidate.id === employeeId);
      return user ? L(user) : employeeId;
    },
    [users, L],
  );
}

/**
 * Address-bar state: `set({ tab: 'history', q: '' })` merges into the query string (empty values are removed)
 * and replaces the history entry, so filters are shareable without filling the back button. Like the core's
 * `useQueryParams`, every change starts from the live address bar; `{ push: true }` adds a history entry instead
 * (opening a record, so Back closes it).
 */
export function useUrlState(): [URLSearchParams, (patch: Record<string, string | null | undefined>, opts?: { push?: boolean }) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (patch: Record<string, string | null | undefined>, opts: { push?: boolean } = {}) => {
      // Built from the live address so two changes made before the next render both survive.
      const next = liveSearchParams();
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setParams(next, { replace: !opts.push });
    },
    [setParams],
  );
  return [params, set];
}

/** "12 days" / "12 يوماً" with the correct Arabic plural. */
export function useDayCount(): (count: number) => string {
  const { lang } = useI18n();
  return useCallback((count) => (lang === 'ar' ? arabicDays(count) : count === 1 ? '1 day' : `${count} days`), [lang]);
}

/** A counted phrase: the singular message for exactly one, otherwise the plural message with `{n}`. */
export function useCounted(): (count: number, one: Msg, many: Msg) => string {
  const { tr } = useI18n();
  return useCallback((count, one, many) => (count === 1 ? tr(one) : tr(many, { n: count })), [tr]);
}
