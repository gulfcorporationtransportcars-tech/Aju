/**
 * Tax settings: VAT on/off, the rate and whether restaurant menu prices
 * include VAT, edited as a draft beside a live worked example. Saving asks
 * for confirmation, updates `@/core/settings` and writes an audit entry
 * (`action: 'settings'`) that says what changed.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { History, Save, TriangleAlert, Undo2 } from 'lucide-react';
import { audit, useAuditEntries } from '@/core/audit';
import { COMPANY } from '@/core/company';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useSettings } from '@/core/settings';
import { Alert, Badge, Button, ConfirmDialog, Field, KeyValue, LinkButton, Money, NumberInput, Panel, Switch, useToast } from '@/core/ui';
import { VAT_SETTINGS_ENTITY } from '@/group/shared/vatHistory';
import type { Msg } from '@/core/types';
import {
  describeVatChange,
  EXAMPLE_MENU_PRICE,
  formatRate,
  isUnusualVatRate,
  validateVatRate,
  vatChangeLines,
  vatDraftChanged,
  vatExample,
  type VatChangeLine,
  type VatDraft,
  type VatSettings,
} from './lib';
import { m } from './messages';

const FORM_ID = 'tax-settings-form';

const CONFIRM_LINE: Record<Exclude<VatChangeLine['kind'], 'rate'>, Msg> = {
  enabled: m.confirmVatOn,
  disabled: m.confirmVatOff,
  menuInclusive: m.confirmMenuInclusive,
  menuExclusive: m.confirmMenuExclusive,
};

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
      if (entry.action === 'settings' && entry.entity === VAT_SETTINGS_ENTITY) return entry;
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
    audit({ action: 'settings', entity: VAT_SETTINGS_ENTITY, entityId: 'VAT', summary: change.summary, meta: change.meta });
    toast.success(tr(m.taxSaved), { description: tr(m.taxSavedDetail) });
  };

  // The confirmation says exactly what is about to change ("The VAT rate changes from 5% to 7.5%"), so a slip
  // such as "7,5" read as 75 is caught before a group-wide rate is saved.
  const pending = useMemo<VatSettings | null>(
    () => (draft.vatRatePct === null || rateError ? null : { ...draft, vatRatePct: draft.vatRatePct }),
    [draft, rateError],
  );
  const changeLines = useMemo(() => (pending ? vatChangeLines(saved, pending) : []), [saved, pending]);
  // Inside an Arabic sentence a bare "5%" shows its sign on the wrong side ("%5"): isolate it left to right.
  const pctText = (value: number) => (lang === 'ar' ? ltr(`${formatRate(value)}%`) : `${formatRate(value)}%`);
  const unusual = draft.vatEnabled && isUnusualVatRate(draft.vatRatePct);
  const unusualText = unusual ? tr(m.unusualRate, { rate: pctText(draft.vatRatePct as number), standard: pctText(COMPANY.defaultVatPct) }) : null;
  const confirmMessage = (
    <span className="flex flex-col gap-2" data-testid="tax-confirm-changes">
      {changeLines.map((line) => (
        <span key={line.kind} className="block font-medium text-ink">
          {line.kind === 'rate' ? tr(m.confirmVatRate, { from: pctText(line.from), to: pctText(line.to) }) : tr(CONFIRM_LINE[line.kind])}
        </span>
      ))}
      {unusualText ? (
        <span className="flex items-start gap-1.5 font-medium text-warn">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{unusualText}</span>
        </span>
      ) : null}
      <span className="block">{tr(m.confirmTaxBody)}</span>
    </span>
  );

  const vatLabel = example.ratePct > 0 ? tr(m.exampleVat, { rate: pctText(example.ratePct) }) : tr(m.exampleNoVat);
  const menuInclusive = draft.menuPricesIncludeVat;
  const menuNote = example.ratePct === 0 ? m.exampleOffNote : menuInclusive ? m.exampleInclusiveNote : m.exampleExclusiveNote;

  return (
    <Panel id="tax" title={tr(m.taxTitle)} subtitle={tr(m.taxSubtitle)}>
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
            hint={draft.vatEnabled ? tr(m.vatRateHint, { rate: pctText(COMPANY.defaultVatPct) }) : tr(m.vatRateOff)}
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
          {unusualText ? (
            <div className="-mt-2" data-testid="tax-unusual-rate">
              <Alert tone="warn">{unusualText}</Alert>
            </div>
          ) : null}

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
        message={confirmMessage}
        confirmLabel={tr(m.saveTax)}
        onCancel={() => setConfirming(false)}
        onConfirm={save}
      />
    </Panel>
  );
}
