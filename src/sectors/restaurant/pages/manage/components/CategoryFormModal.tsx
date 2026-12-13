/** Add or edit a menu category: bilingual name, the station its items are prepared at, and whether it is on sale. */
import { useState, type FormEvent } from 'react';
import { ChefHat, Coffee } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, BilingualInput, Button, Field, Modal, SegmentedControl, Select, Switch, useToast } from '@/core/ui';
import {
  REVENUE_CLASS_LABELS,
  STATION_LABELS,
  addCategory,
  errorMessage,
  updateCategory,
  type CategoryError,
  type MenuCategory,
  type RevenueClass,
  type Station,
} from '@/sectors/restaurant/data';
import type { Bilingual } from '../lib';
import { menu } from '../messages';

const FORM_ID = 'menu-category-form';

export interface CategoryFormModalProps {
  /** The category being edited; `null` adds a new one. Give the modal a `key` so each one starts from its own values. */
  category: MenuCategory | null;
  open: boolean;
  onClose: () => void;
}

export function CategoryFormModal({ category, open, onClose }: CategoryFormModalProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const [name, setName] = useState<Bilingual>({ ar: category?.name_ar ?? '', en: category?.name_en ?? '' });
  const [station, setStation] = useState<Station>(category?.station ?? 'kitchen');
  const [revenueClass, setRevenueClass] = useState<RevenueClass>(category?.revenueClass ?? 'food');
  const [active, setActive] = useState(category?.active ?? true);
  const [touched, setTouched] = useState(false);
  const [refusal, setRefusal] = useState<CategoryError | null>(null);

  const nameMissing = name.ar.trim() === '' && name.en.trim() === '';

  const chooseStation = (next: Station) => {
    setStation(next);
    // A new category follows its station: drinks from the barista are beverage sales.
    if (!category) setRevenueClass(next === 'barista' ? 'beverage' : 'food');
    setRefusal(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (nameMissing) return;
    const input = { name_ar: name.ar.trim(), name_en: name.en.trim(), station, revenueClass, active };
    const result = category ? updateCategory(category.id, input) : addCategory(input);
    if (!result.ok) return setRefusal(result.error);
    toast.success(tr(category ? menu.categorySaved : menu.categoryAdded, { name: L(result.value) }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(category ? menu.categoryEditTitle : menu.categoryAddTitle)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={nameMissing} data-testid="category-save">
            {tr(menu.saveCategory)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        <BilingualInput
          label={tr(menu.categoryName)}
          value={name}
          onChange={(next) => {
            setName(next);
            setTouched(true);
            setRefusal(null);
          }}
          required="either"
          error={touched && nameMissing ? tr(menu.nameRequired) : undefined}
        />
        <Field label={tr(menu.categoryStation)} hint={tr(menu.categoryStationHint)}>
          <SegmentedControl<Station>
            label={tr(menu.categoryStation)}
            value={station}
            onChange={chooseStation}
            options={[
              { value: 'kitchen', label: tr(STATION_LABELS.kitchen), icon: ChefHat, testId: 'category-station-kitchen' },
              { value: 'barista', label: tr(STATION_LABELS.barista), icon: Coffee, testId: 'category-station-barista' },
            ]}
          />
        </Field>
        <Field label={tr(menu.revenueClass)} className="max-w-xs">
          <Select
            value={revenueClass}
            onChange={(value) => setRevenueClass(value as RevenueClass)}
            options={[
              { value: 'food', label: tr(REVENUE_CLASS_LABELS.food) },
              { value: 'beverage', label: tr(REVENUE_CLASS_LABELS.beverage) },
            ]}
          />
        </Field>
        {category ? (
          <div>
            <Switch checked={active} onChange={setActive} label={<span className="font-medium">{tr(menu.categoryVisible)}</span>} />
            <p className="ms-[52px] mt-1 text-[13px] text-ink-2">{tr(menu.categoryVisibleHint)}</p>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
