/** Shared hooks of the procurement module: permissions, staff names and address-bar state. */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hasRole, useAuth, useCurrentUser } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { CAN } from '@/sectors/construction/data';
import { daysText } from './lib';

/** What the signed-in role may do on these screens — the same role lists the store actions enforce. */
export interface ProcurementPermissions {
  /** Suppliers, price lists, purchase orders: create, edit, submit, cancel, close (manager, procurement officer). */
  canPurchase: boolean;
  /** Approve or reject purchase orders (manager). */
  canApprove: boolean;
  /** Receive goods against a purchase order (manager, storekeeper, procurement officer). */
  canReceive: boolean;
  /** Pay supplier bills, and so see the payables screen (manager, procurement officer). */
  canPay: boolean;
}

export function usePermissions(): ProcurementPermissions {
  const user = useCurrentUser();
  return useMemo(
    () => ({
      canPurchase: hasRole(user, CAN.purchase),
      canApprove: hasRole(user, CAN.approvePurchase),
      canReceive: hasRole(user, CAN.receiveGoods),
      canPay: hasRole(user, CAN.paySuppliers),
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
 * Address-bar state: `set({ tab: 'bills', bill: null })` merges into the query string (empty values are removed)
 * and replaces the history entry, so filters and open records are shareable without filling the back button.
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
  return useCallback((count) => daysText(count, lang), [lang]);
}
