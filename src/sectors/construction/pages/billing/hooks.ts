/** Shared hooks of the progress-billing module: permissions, user names, address-bar state and the project filter. */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hasRole, isManager, useAuth, useCurrentUser } from '@/core/auth';
import { arabicDays } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { CAN, useConstruction, type Project } from '@/sectors/construction/data';

/** What the signed-in role may do on these screens — the same role lists the store actions enforce. */
export interface BillingPermissions {
  /** Draft, submit, certify certificates; record client payments and the advance; release retention (manager, QS). */
  canBill: boolean;
  /** Propose variations and set their completion % (manager, QS). */
  canPropose: boolean;
  /** Approve or reject variations (manager). */
  canApprove: boolean;
  /** Department manager or the owner. */
  isManager: boolean;
}

export function usePermissions(): BillingPermissions {
  const user = useCurrentUser();
  return useMemo(
    () => ({
      canBill: hasRole(user, CAN.billing),
      canPropose: hasRole(user, CAN.proposeVariation),
      canApprove: hasRole(user, CAN.approveVariation),
      isManager: isManager(user),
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
 * Address-bar state: `set({ project: id, status: null })` merges into the query string (empty values are
 * removed) and replaces the history entry, so filters are shareable without filling the back button.
 */
export function useUrlState(): [URLSearchParams, (patch: Record<string, string | null | undefined>) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (patch: Record<string, string | null | undefined>) => {
      // Built from the live address so two changes made before the next render both survive.
      const next = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setParams(next, { replace: true });
    },
    [setParams],
  );
  return [params, set];
}

/**
 * The project named by `?project=` (an id or a project code), the full project list in code order, and a setter
 * that keeps the address bar in step. An unknown value reads as "all projects".
 */
export function useProjectFilter(): {
  projects: Project[];
  project: Project | undefined;
  projectId: string | null;
  setProject: (projectId: string | null) => void;
} {
  const [params, setParams] = useUrlState();
  const all = useConstruction((state) => state.projects);
  const projects = useMemo(() => [...all].sort((a, b) => a.code.localeCompare(b.code)), [all]);
  const wanted = params.get('project');
  const project = wanted ? projects.find((candidate) => candidate.id === wanted || candidate.code === wanted) : undefined;
  const setProject = useCallback((projectId: string | null) => setParams({ project: projectId }), [setParams]);
  return { projects, project, projectId: project?.id ?? null, setProject };
}

/** "12 days" / "12 يوماً" with the correct Arabic plural. */
export function useDayCount(): (count: number) => string {
  const { lang } = useI18n();
  return useCallback((count) => (lang === 'ar' ? arabicDays(count) : count === 1 ? '1 day' : `${count} days`), [lang]);
}
