/**
 * Tax settings: VAT on/off, the rate and whether restaurant menu prices
 * include VAT, edited as a draft beside a live worked example. Saving asks
 * for confirmation, updates `@/core/settings` and writes an audit entry
 * (`action: 'settings'`) that says what changed.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { History, Save, Undo2 } from 'lucide-react';
import { audit, useAuditEntries } from '@/core/audit';
import { COMPANY } from '@/core/company';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useSettings } from '@/core/settings';
import { Alert, Badge, Button, ConfirmDialog, Field, KeyValue, LinkButton, Money, NumberInput, Panel, Switch, useToast } from '@/core/ui';
import {
  describeVatChange,
  EXAMPLE_MENU_PRICE,
  formatRate,
  validateVatRate,
  vatDraftChanged,
  vatExample,
  type VatDraft,
  type VatSettings,
} from './lib';
import { m } from './messages';

const FORM_ID = 'tax-settings-form';
/** Entity name of tax-settings entries in the audit trail. */
const AUDIT_ENTITY = 'vat_settings';

export function TaxPanel() {
  const { tr, lang, date } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const vatEnabled = useSettings((state) => state.vatEnabled);
  const vatRatePct = useSettings((state) => state.vatRatePct);
  const menuPricesIncludeVat = useSettings((state) => state.menuPricesIncludeVat);
  const saved = useMemo<VatSettings>(() => ({ vatEnabled, vatRatePct, menuPricesIncludeVat }), [vatEnabled, vatRatePct, menuPricesIncludeVat]);
  const entries = useAuditEntries();

  const [draft, setDraft] = useState<VatDraft>(saved);
  const [confirming, setConfirming] = useState(false);
  // Settings saved elsewhere (another window) replace the form's working copy.
  useEffect(() => setDraft(saved), [saved]);

  const rateError = validateVatRate(draft.vatRatePct);
  const dirty = vatDraftChanged(saved, draft);
  const example = useMemo(() => vatExample(draft), [draft]);
  const lastChange = useMemo(() => {
    for (let index = entries.length - 1; index >= 0; index--) {
      const entry = entries[index]!;
      if (entry.action === 'settings' && entry.entity === AUDIT_ENTITY) return entry;
    }
    return null;
  }, [entries]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || rateError) return;
    setConfirming(true);
  };

  const save = () => {
    setConfirming(false);
    if (rateError || draft.vatRatePct === null) return;
    const next: VatSettings = { ...draft, vatRatePct: draft.vatRatePct };
    const change = describeVatChange(saved, next);
    if (!change) return;
    useSettings.getState().setVat(next);
    audit({ action: 'settings', entity: AUDIT_ENTITY, entityId: 'VAT', summary: change.summary, meta: change.meta });
    toast.success(tr(m.taxSaved), { description: tr(m.taxSavedDetail) });
  };

  const rate = formatRate(example.ratePct);
  const vatLabel = example.ratePct > 0 ? tr(m.exampleVat, { rate }) : tr(m.exampleNoVat);
  const menuInclusive = draft.menuPricesIncludeVat;
  const menuNote = example.ratePct === 0 ? m.exampleOffNote : menuInclusive ? m.exampleInclusiveNote : m.exampleExclusiveNote;

  return (
    <Panel id="tax" className="scroll-mt-4" title={tr(m.taxTitle)} subtitle={tr(m.taxSubtitle)}>
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-5">
          <div>
            <Switch
              checked={draft.vatEnabled}
              onChange={(next) => setDraft((current) => ({ ...current, vatEnabled: next }))}
              label={<span className="font-medium">{tr(m.vatEnabled)}</span>}
            />
            <p className="ms-[52px] mt-1 text-[13px] text-ink-2">{tr(m.vatEnabledHint)}</p>
          </div>

          <Field
            label={tr(m.vatRate)}
            required
            className="max-w-xs"
            hint={draft.vatEnabled ? tr(m.vatRateHint, { rate: formatRate(COMPANY.defaultVatPct) }) : tr(m.vatRateOff)}
            error={rateError ? tr(rateError === 'required' ? m.vatRateRequired : m.vatRateRange) : undefined}
          >
            <NumberInput
              value={draft.vatRatePct}
              onChange={(next) => setDraft((current) => ({ ...current, vatRatePct: next }))}
              decimals={2}
              step={0.5}
              suffix="%"
              name="vatRatePct"
            />
          </Field>

          <div>
            <Switch
              checked={draft.menuPricesIncludeVat}
              onChange={(next) => setDraft((current) => ({ ...current, menuPricesIncludeVat: next }))}
              label={<span className="font-medium">{tr(m.menuInclusive)}</span>}
            />
            <p className="ms-[52px] mt-1 text-[13px] text-ink-2">{tr(m.menuInclusiveHint)}</p>
          </div>

          <Alert tone="info">{tr(m.issuedKeepTotals)}</Alert>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" icon={Save} disabled={!dirty || rateError !== null} data-testid="tax-save">
              {tr(m.saveTax)}
            </Button>
            <Button icon={Undo2} disabled={!dirty} onClick={() => setDraft(saved)} data-testid="tax-discard">
              {tr(m.discard)}
            </Button>
            {dirty ? (
              <Badge tone="warn" className="ms-1">
                {tr(m.unsaved)}
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3 text-[13px] text-ink-2">
            <p data-testid="tax-last-changed">
              {lastChange
                ? tr(m.lastChanged, { name: lang === 'ar' ? lastChange.actorName_ar : lastChange.actorName_en, date: date(lastChange.at) })
                : tr(m.neverChanged)}
            </p>
            <LinkButton size="sm" variant="ghost" icon={History} to={path('audit?action=settings')}>
              {tr(m.viewChanges)}
            </LinkButton>
          </div>
        </form>

        <section aria-labelledby="tax-example" className="min-w-0 rounded-lg border border-line bg-canvas p-4" data-testid="tax-example">
          <h3 id="tax-example" className="text-sm font-semibold text-ink">
            {tr(m.exampleTitle)}
          </h3>
          <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.exampleLive)}</p>

          <h4 className="mt-4 text-[13px] font-semibold text-ink">{tr(m.exampleInvoice)}</h4>
          <div data-testid="example-invoice">
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(m.exampleNet), value: <Money value={example.invoice.taxable} /> },
                { label: vatLabel, value: <Money value={example.invoice.vat} /> },
                { label: <span className="font-semibold text-ink">{tr(m.exampleTotal)}</span>, value: <Money value={example.invoice.total} strong /> },
              ]}
            />
          </div>

          <h4 className="mt-5 text-[13px] font-semibold text-ink">{tr(m.exampleMenu)}</h4>
          <div data-testid="example-menu">
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(m.exampleMenuPrice), value: <Money value={EXAMPLE_MENU_PRICE} /> },
                { label: tr(m.exampleNetOfVat), value: <Money value={example.menu.taxable} /> },
                { label: vatLabel, value: <Money value={example.menu.vat} /> },
                { label: <span className="font-semibold text-ink">{tr(m.exampleGuestPays)}</span>, value: <Money value={example.menu.total} strong /> },
              ]}
            />
          </div>
          <p className="mt-2 text-[13px] text-ink-2">{tr(menuNote)}</p>
        </section>
      </div>

      <ConfirmDialog
        open={confirming}
        title={tr(m.confirmTaxTitle)}
        message={tr(m.confirmTaxBody)}
        confirmLabel={tr(m.saveTax)}
        onCancel={() => setConfirming(false)}
        onConfirm={save}
      />
    </Panel>
  );
}
