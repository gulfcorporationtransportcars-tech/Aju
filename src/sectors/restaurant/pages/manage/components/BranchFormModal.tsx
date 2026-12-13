/**
 * Add a branch or edit one: code (when adding), bilingual name and address, phone, municipal licence, activity
 * code and the bilingual receipt footer. A new branch shares the menu and recipes and starts with a starter floor
 * plan, its own empty stock room and no documents.
 */
import { useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, BilingualInput, Button, Field, Input, Modal, useToast } from '@/core/ui';
import { addBranch, errorMessage, updateBranch, useRestaurant, type BranchConfig, type BranchError } from '@/sectors/restaurant/data';
import { branchDraftOf, branchInputOf, branchPatchOf, branchProblems, normaliseBranchId, type BranchDraft, type BranchField } from '../lib';
import { br } from '../messages';

const FORM_ID = 'branch-form';

export interface BranchFormModalProps {
  /** The branch being edited; `null` adds one. Give the modal a `key` per branch. */
  branch: BranchConfig | null;
  open: boolean;
  onClose: () => void;
}

export function BranchFormModal({ branch, open, onClose }: BranchFormModalProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const branches = useRestaurant((state) => state.branches);
  const adding = branch === null;
  const [draft, setDraft] = useState<BranchDraft>(() => branchDraftOf(branch ?? undefined));
  const [touched, setTouched] = useState<ReadonlySet<BranchField>>(new Set());
  const [refusal, setRefusal] = useState<BranchError | null>(null);

  const problems = branchProblems(
    draft,
    branches.map((candidate) => candidate.id),
    adding,
  );
  const invalid = Object.keys(problems).length > 0;
  const shown = (field: BranchField) => (touched.has(field) ? problems[field] : undefined);

  const change = (patch: Partial<BranchDraft>, field?: BranchField) => {
    setDraft((current) => ({ ...current, ...patch }));
    if (field) setTouched((current) => (current.has(field) ? current : new Set(current).add(field)));
    setRefusal(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid) {
      setTouched(new Set<BranchField>(['id', 'name', 'licenseNo']));
      return;
    }
    const result = adding ? addBranch(branchInputOf(draft)) : updateBranch(branch.id, branchPatchOf(draft));
    if (!result.ok) return setRefusal(result.error);
    toast.success(tr(adding ? br.added : br.saved, { name: L(result.value) }));
    onClose();
  };

  const idError = shown('id');
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={adding ? tr(br.addTitle) : tr(br.editTitle, { name: L(branch) })}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="branch-save">
            {tr(br.saveBranch)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

        {adding ? (
          <Field label={tr(br.code)} required hint={tr(br.codeHint)} error={idError ? tr(errorMessage(idError)) : undefined} className="max-w-xs">
            <Input
              ltr
              name="id"
              value={draft.id}
              maxLength={24}
              autoCapitalize="characters"
              placeholder="BR2-QURUM"
              onChange={(event) => change({ id: normaliseBranchId(event.target.value) }, 'id')}
            />
          </Field>
        ) : null}

        <BilingualInput label={tr(br.name)} value={draft.name} onChange={(name) => change({ name }, 'name')} required="either" error={shown('name') ? tr(br.nameRequired) : undefined} />
        <BilingualInput label={tr(br.address)} value={draft.address} onChange={(address) => change({ address })} multiline />

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={tr(br.licence)} required error={shown('licenseNo') ? tr(errorMessage('license_required')) : undefined}>
            <Input ltr name="licenseNo" value={draft.licenseNo} maxLength={24} placeholder="L3326069" onChange={(event) => change({ licenseNo: event.target.value }, 'licenseNo')} />
          </Field>
          <Field label={tr(br.activityCode)} hint={tr(br.activityHint)}>
            <Input ltr name="activityCode" value={draft.activityCode} maxLength={16} inputMode="numeric" placeholder="561007" onChange={(event) => change({ activityCode: event.target.value })} />
          </Field>
          <Field label={tr(br.phone)}>
            <Input ltr type="tel" name="phone" value={draft.phone} maxLength={24} placeholder="+968" onChange={(event) => change({ phone: event.target.value })} />
          </Field>
        </div>

        <BilingualInput label={tr(br.footer)} hint={tr(br.footerHint)} value={draft.receiptFooter} onChange={(receiptFooter) => change({ receiptFooter })} />

        {adding ? <Alert tone="info">{tr(br.starterPlan)}</Alert> : null}
      </form>
    </Modal>
  );
}
