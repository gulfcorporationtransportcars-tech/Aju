/** Pieces shared by the management screens: counted nouns, staff names and the branch picker. */
import { useMemo } from 'react';
import { MapPinned } from 'lucide-react';
import { findUser } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useQueryParams } from '@/core/lib/query';
import type { Lang } from '@/core/types';
import { Alert, Button, LinkButton, Select } from '@/core/ui';
import { useRestaurant, type BranchConfig } from '@/sectors/restaurant/data';
import { m, type CountForms } from '../messages';

/** A counted noun with the right plural: "1 receipt", "3 receipts" / "إيصال واحد", "3 إيصالات", "12 إيصالاً". */
export function countText(n: number, forms: CountForms, lang: Lang): string {
  const count = Math.abs(Math.round(n));
  let template: string;
  if (lang === 'ar') {
    const tail = count % 100;
    template = count === 1 ? forms.ar[0] : count === 2 ? forms.ar[1] : count === 0 || (tail >= 3 && tail <= 10) ? forms.ar[2] : forms.ar[3];
  } else {
    template = count === 1 ? forms.en[0] : forms.en[1];
  }
  return template.replace('{n}', new Intl.NumberFormat('en-US').format(count));
}

/** Name of an employee in the interface language; the employee id when the person is no longer on the staff list. */
export function staffName(employeeId: string | undefined, lang: Lang): string {
  const user = findUser(employeeId);
  if (!user) return employeeId || '—';
  return (lang === 'ar' ? user.name_ar || user.name_en : user.name_en || user.name_ar) || employeeId || '—';
}

export interface BranchChoice {
  /** The branch the screen shows. */
  branchId: string;
  branch: BranchConfig | undefined;
  /** The branch this device works in. */
  active: BranchConfig | undefined;
  /** Branches that can be picked: the active ones, and the one on screen. */
  options: BranchConfig[];
  /** The screen shows another branch than the one the device works in. */
  viewingOther: boolean;
  setBranch: (branchId: string) => void;
}

/**
 * Which branch a reporting screen shows. It follows the device's branch unless the address carries
 * `?branch=<id>`, so a manager can read another branch's figures without moving the till to it.
 */
export function useBranchChoice(): BranchChoice {
  const branches = useRestaurant((state) => state.branches);
  const activeBranchId = useRestaurant((state) => state.activeBranchId);
  const [params, patch] = useQueryParams();
  const wanted = params.get('branch');
  return useMemo(() => {
    const active = branches.find((branch) => branch.id === activeBranchId);
    const branch = branches.find((candidate) => candidate.id === wanted) ?? active;
    const branchId = branch?.id ?? activeBranchId;
    return {
      branchId,
      branch,
      active,
      options: branches.filter((candidate) => candidate.active || candidate.id === branchId),
      viewingOther: branchId !== activeBranchId,
      setBranch: (next: string) => patch({ branch: next === activeBranchId ? '' : next }),
    };
  }, [branches, activeBranchId, wanted, patch]);
}

/** The branch picker of a reporting screen — rendered only when there is more than one branch to pick from. */
export function BranchSelect({ choice }: { choice: BranchChoice }) {
  const { tr, L, lang } = useI18n();
  if (choice.options.length < 2) return null;
  return (
    <Select
      aria-label={tr(m.branch)}
      className="w-56 max-w-full"
      value={choice.branchId}
      onChange={choice.setBranch}
      options={choice.options.map((branch) => ({
        value: branch.id,
        label: branch.id === choice.active?.id ? `${L(branch)}${lang === 'ar' ? '، ' : ', '}${tr(m.thisDevice)}` : L(branch),
      }))}
    />
  );
}

/** Says so when the figures on screen are not those of the branch the device works in. */
export function OtherBranchNote({ choice }: { choice: BranchChoice }) {
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  if (!choice.viewingOther || !choice.branch || !choice.active) return null;
  return (
    <Alert
      tone="info"
      icon={MapPinned}
      title={tr(m.otherBranchTitle, { branch: L(choice.branch) })}
      action={
        <span className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => choice.setBranch(choice.active!.id)}>
            {tr(m.backToActive, { active: L(choice.active) })}
          </Button>
          <LinkButton size="sm" variant="ghost" to={path('branches')}>
            {tr(m.manageBranches)}
          </LinkButton>
        </span>
      }
    >
      {tr(m.otherBranchBody, { active: L(choice.active) })}
    </Alert>
  );
}
