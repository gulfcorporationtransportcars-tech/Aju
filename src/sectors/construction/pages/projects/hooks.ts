/** Shared hooks of the projects module: permissions, user names and address-bar state. */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hasRole, isManager, useAuth, useCurrentUser, type Role } from '@/core/auth';
import { arabicDays } from '@/core/date';
import { useI18n, type Msg } from '@/core/i18n';
import { CAN } from '@/sectors/construction/data';
import { arabicMonths } from './lib';

/** What the signed-in role may do on these screens — the same role lists the store actions enforce. */
export interface ProjectPermissions {
  /** Register / edit projects, change their status, book direct expenses (manager, QS). */
  canManageProjects: boolean;
  /** BOQ items and progress (manager, QS). */
  canManageBoq: boolean;
  /** Raise or cancel requisitions (manager, site engineer). */
  canRequisition: boolean;
  /** Approve or reject requisitions (manager). */
  canApprove: boolean;
  /** Issue from the warehouse (manager, storekeeper). */
  canIssue: boolean;
  /** Open the progress-billing screens (manager, QS). */
  canSeeBilling: boolean;
  /** Open site logs / equipment / subcontracts (manager, site engineer, QS). */
  canSeeSite: boolean;
  /** Open the project registry and project files (manager, site engineer, QS) — the storekeeper cannot. */
  canSeeProjects: boolean;
  /** Department manager or the owner. */
  isManager: boolean;
  employeeId: string;
  role: Role | null;
}

/** Route roles of the project file and of the site screens (see the sector route map). */
const SITE_SCREENS: readonly Role[] = ['construction_manager', 'site_engineer', 'quantity_surveyor'];

export function usePermissions(): ProjectPermissions {
  const user = useCurrentUser();
  return useMemo(
    () => ({
      canManageProjects: hasRole(user, CAN.manageProjects),
      canManageBoq: hasRole(user, CAN.manageBoq),
      canRequisition: hasRole(user, CAN.requisition),
      canApprove: hasRole(user, CAN.approveRequisition),
      canIssue: hasRole(user, CAN.issueRequisition),
      canSeeBilling: hasRole(user, CAN.billing),
      canSeeSite: hasRole(user, SITE_SCREENS),
      canSeeProjects: hasRole(user, SITE_SCREENS),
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
 * Address-bar state: `set({ tab: 'boq', q: '' })` merges into the query string (empty values are removed) and
 * replaces the history entry, so filters are shareable without filling the back button.
 */
export function useUrlState(): [URLSearchParams, (patch: Record<string, string | null | undefined>, opts?: { push?: boolean }) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (patch: Record<string, string | null | undefined>, opts: { push?: boolean } = {}) => {
      // Built from the live address so two changes made before the next render both survive.
      const next = new URLSearchParams(window.location.search);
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

/** "12 months" / "12 شهراً" with the correct Arabic plural. */
export function useMonthCount(): (count: number) => string {
  const { lang } = useI18n();
  return useCallback((count) => (lang === 'ar' ? arabicMonths(count) : count === 1 ? '1 month' : `${count} months`), [lang]);
}

/** A counted phrase: the singular message for exactly one, otherwise the plural message with `{n}`. */
export function useCounted(): (count: number, one: Msg, many: Msg) => string {
  const { tr } = useI18n();
  return useCallback((count, one, many) => (count === 1 ? tr(one) : tr(many, { n: count })), [tr]);
}
