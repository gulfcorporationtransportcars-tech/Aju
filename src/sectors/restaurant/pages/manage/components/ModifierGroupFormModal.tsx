/**
 * Add or edit a modifier group: bilingual name, how many options a guest must and may pick, and the options
 * with their bilingual names and paid add-on prices. The ingredients an option adds (its add-on recipe) are
 * edited under Recipes & costing and pass through this form untouched.
 */
import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, CookingPot, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Badge, BilingualInput, Button, Field, IconButton, Input, Modal, MoneyInput, NumberInput, useToast } from '@/core/ui';
import { addModifierGroup, errorMessage, updateModifierGroup, type ModifierGroup, type ModifierGroupError } from '@/sectors/restaurant/data';
import { emptyOption, groupDraftOf, groupInputOf, groupProblems, moved, type GroupDraft, type GroupField, type OptionDraft } from '../lib';
import { m, menu } from '../messages';

const FORM_ID = 'menu-group-form';

export interface ModifierGroupFormModalProps {
  /** The group being edited; `null` adds a new one. Give the modal a `key` per group. */
  group: ModifierGroup | null;
  open: boolean;
  onClose: () => void;
}

export function ModifierGroupFormModal({ group, open, onClose }: ModifierGroupFormModalProps) {
  const { tr, L, lang } = useI18n();
  const toast = useToast();
  const [draft, setDraft] = useState<GroupDraft>(() => groupDraftOf(group ?? undefined));
  const [touched, setTouched] = useState<ReadonlySet<GroupField>>(new Set());
  const [unreadable, setUnreadable] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<ModifierGroupError | null>(null);

  const problems = groupProblems(draft);
  const invalid = Object.keys(problems).length > 0 || unreadable.size > 0;
  const shown = (field: GroupField) => (touched.has(field) ? problems[field] : undefined);

  const change = (patch: Partial<GroupDraft>, field?: GroupField) => {
    setDraft((current) => ({ ...current, ...patch }));
    if (field) setTouched((current) => new Set(current).add(field));
    setRefusal(null);
  };
  const changeOption = (key: string, patch: Partial<OptionDraft>) => change({ options: draft.options.map((option) => (option.key === key ? { ...option, ...patch } : option)) }, 'options');
  const markUnreadable = (key: string, value: boolean) =>
    setUnreadable((current) => {
      if (current.has(key) === value) return current;
      const next = new Set(current);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });
  const removeOption = (key: string) => {
    markUnreadable(key, false);
    change({ options: draft.options.filter((option) => option.key !== key) }, 'options');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid) return;
    const input = groupInputOf(draft);
    const result = group ? updateModifierGroup(group.id, input) : addModifierGroup(input);
    if (!result.ok) return setRefusal(result.error);
    toast.success(tr(group ? menu.groupSaved : menu.groupAdded, { name: L(result.value) }), group ? undefined : { description: tr(menu.groupAddedBody) });
    onClose();
  };

  const optionsError = unreadable.size > 0 ? tr(m.unreadableAmount) : shown('options') === 'invalid_price' ? tr(menu.optionPriceInvalid) : shown('options') ? tr(menu.optionsInvalid) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={group ? tr(menu.groupEditTitle, { name: L(group) }) : tr(menu.groupAddTitle)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="group-save">
            {tr(menu.saveGroup)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-5">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        <BilingualInput
          label={tr(menu.groupName)}
          value={draft.name}
          onChange={(name) => change({ name }, 'name')}
          required="either"
          error={shown('name') ? tr(menu.nameRequired) : undefined}
        />

        <div>
          <div className="grid max-w-md grid-cols-2 gap-4">
            <Field label={tr(menu.groupMin)} required hint={tr(menu.groupMinHint)}>
              <NumberInput name="min" value={draft.min} onChange={(min) => change({ min }, 'limits')} min={0} max={20} invalid={!!shown('limits')} />
            </Field>
            <Field label={tr(menu.groupMax)} required hint={tr(menu.groupMaxHint)}>
              <NumberInput name="max" value={draft.max} onChange={(max) => change({ max }, 'limits')} min={1} max={20} invalid={!!shown('limits')} />
            </Field>
          </div>
          {shown('limits') ? <p className="mt-2 text-[13px] font-medium text-bad">{tr(menu.limitsInvalid)}</p> : null}
        </div>

        <section className="flex flex-col gap-3 border-t border-line pt-5">
          <div>
            <h3 className="text-sm font-semibold text-ink">{tr(menu.options)}</h3>
            <p className="mt-0.5 text-[13px] text-ink-2">{tr(menu.optionsHint)}</p>
          </div>
          <ul className="flex flex-col gap-3" data-testid="group-options">
            {draft.options.map((option, index) => {
              const n = index + 1;
              const inputs = [
                <Input
                  key="ar"
                  dir="rtl"
                  lang="ar"
                  value={option.name.ar}
                  onChange={(event) => changeOption(option.key, { name: { ...option.name, ar: event.target.value } })}
                  aria-label={tr(menu.optionNameAr, { n })}
                  placeholder={tr(menu.sizeArPlaceholder)}
                  maxLength={60}
                />,
                <Input
                  key="en"
                  dir="ltr"
                  lang="en"
                  value={option.name.en}
                  onChange={(event) => changeOption(option.key, { name: { ...option.name, en: event.target.value } })}
                  aria-label={tr(menu.optionNameEn, { n })}
                  placeholder={tr(menu.sizeEnPlaceholder)}
                  maxLength={60}
                />,
              ];
              const name = lang === 'ar' ? option.name.ar || option.name.en : option.name.en || option.name.ar;
              return (
                <li key={option.key} className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8.5rem_auto]">
                  {lang === 'ar' ? inputs : [inputs[1], inputs[0]]}
                  <div className="min-w-0">
                    <MoneyInput
                      value={option.price}
                      onChange={(price) => changeOption(option.key, { price })}
                      onUnreadableChange={(value) => markUnreadable(option.key, value)}
                      aria-label={tr(menu.optionPrice, { n })}
                      invalid={unreadable.has(option.key)}
                    />
                    {option.recipe?.length ? (
                      <Badge size="sm" icon={CookingPot} className="mt-1">
                        {tr(menu.hasRecipe)}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex justify-end">
                    <IconButton icon={ArrowUp} size="sm" label={tr(m.moveUp, { name: name || String(n) })} disabled={index === 0} onClick={() => change({ options: moved(draft.options, index, -1) })} />
                    <IconButton
                      icon={ArrowDown}
                      size="sm"
                      label={tr(m.moveDown, { name: name || String(n) })}
                      disabled={index === draft.options.length - 1}
                      onClick={() => change({ options: moved(draft.options, index, 1) })}
                    />
                    <IconButton icon={Trash2} size="sm" label={tr(menu.removeOption, { n })} disabled={draft.options.length <= 1} onClick={() => removeOption(option.key)} />
                  </div>
                </li>
              );
            })}
          </ul>
          {optionsError ? <p className="text-[13px] font-medium text-bad">{optionsError}</p> : null}
          <div>
            <Button icon={Plus} size="sm" onClick={() => change({ options: [...draft.options, emptyOption()] })} data-testid="group-add-option">
              {tr(menu.addOption)}
            </Button>
          </div>
          <p className="text-[13px] text-ink-2">{tr(menu.addonRecipesNote)}</p>
        </section>
      </form>
    </Modal>
  );
}
