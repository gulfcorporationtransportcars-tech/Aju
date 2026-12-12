# Kit reference

The shared building blocks every screen is made of. Read this before writing a page; do not re-implement
anything listed here. The contract around them (money, bilingual text, RTL, stores, roles) is in
[`ARCHITECTURE.md`](./ARCHITECTURE.md).

| Kit | Import | What it gives you |
| --- | --- | --- |
| UI | `@/core/ui` | Buttons, badges, panels, stat tiles, form controls, money, tables, tabs, modals, toasts, menus, PIN pad, signature pad |
| Charts | `@/core/charts` | Bar, line, sparkline, heatmap, share bar, meter, chart card with table view |
| Print | `@/core/print` | Print preview, bilingual A4 documents, 80mm receipts and reports, QR codes, amount in words |
| Layout | `@/core/layout` | Workspace shell, navigation, route guards, access denied |

Rules that cut across the kits:

- **Money on screen** goes through `<Money>` or `money()` / `amount()` from `useI18n()`. Amounts are integer
  baisa and always show three decimals. Charts are the one exception: axes use `formatAxisOMR`, tooltips `money`.
- **Numbers, codes, plates, phone numbers and dates** inside Arabic text get the `num` class (or `Input ltr`,
  or `doc-num` inside a printed document) so they read left to right.
- **Status** is always an icon plus a label (`Badge`, `ExpiryBadge`, `Meter` tones), never colour alone.
- **Printing**: only `DocumentSheet`, `ThermalReceipt` or `ThermalReport` go inside `PrintPreview` / `printNow`.
- **Approvals by PIN** use `PinPad` with `verifyManagerPin(workspace, pin)` from `@/core/auth`; set `busy` while
  checking and clear `error` on success.
- **Page titles**: `useDocumentTitle(pageName)` appends the company name itself.
- A live gallery of every component is served in development at `/__kit` (`/__kit/ui`, `/__kit/overlays`,
  `/__kit/charts`, `/__kit/print`; add `?sector=logistics|construction|restaurant|group` for the accent).

<!-- source: ui-primitives -->
### UI primitives (`@/core/ui`) and hooks (`@/core/lib/hooks`)

Inside `src/core/ui`, import sibling files directly (`./Button`), not the barrel.

#### Button.tsx
- `ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'`; `ButtonSize = 'sm' | 'md' | 'lg' | 'touch'` (32 / 36 / 44 / 56 px).
- `Button` (forwardRef): button attributes plus `variant='secondary'`, `size='md'`, `icon`, `iconEnd`, `flipIcon`, `loading`, `block`. `type` defaults to `"button"`. `loading` disables and sets `aria-busy`. `danger` is soft red, filling on hover.
  `<Button variant="primary" icon={Plus} onClick={create}>{tr(m.createWaybill)}</Button>`
- `IconButton` (forwardRef): `icon`, `label` (aria-label and title), `variant='ghost'`, `size`, `flipIcon`.
  `<IconButton icon={Printer} label={tr(common.print)} />`
- `LinkButton`: `to`, `variant`, `size`, `icon`, `iconEnd`, `flipIcon`, `block`, `className`, `children`, `state`, `target`, `replace`, `onClick`, `aria-label`.
  `<LinkButton to="/logistics/trips" iconEnd={ArrowRight} flipIcon>…</LinkButton>`
- `buttonClasses({ variant, size, block })`: class string for anything that must look like a button.

#### Badge.tsx
- `Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad' | 'info'`.
- `TONE_SOFT`, `TONE_TEXT` (class per tone); `TONE_ICON` (good / warn / bad / info); `toneIcon(tone)`.
- `Badge`: `tone='neutral'`, `icon` (LucideIcon or `false`), `size='md'` (`'sm'` for tables), `className`, `title`, `children`. Status tones show an icon unless `icon={false}`.
  `<Badge tone="good">{tr(common.paid)}</Badge>`
- `ExpiryBadge`: `date`, `warnDays=30`, `criticalDays=7`, `showDate`, `size`, `className`. Expired and critical are bad, warning is warn, ok is good ("Valid"); no date renders "—".
  `<ExpiryBadge date={vehicle.mulkiyaExpiry} showDate />`

#### Panel.tsx
- `Panel`: `title`, `subtitle`, `actions`, `padding='md'` (`'none' | 'sm' | 'md'`), `className`, `bodyClassName`, `id`, `children`. Flat `<section>`; header only when it has content.
  `<Panel title={tr(m.trips)} padding="none"><DataTable … /></Panel>`
- `PageHeader`: `title`, `subtitle`, `actions`, `back={{ to, label }}`, `meta`, `className`. Renders the `h1`; start every page with it.

#### StatTile.tsx
- `StatTile`: `label`, `value` (number, string or node such as `<Money>`), `hint`, `icon`, `tone` (colours the icon chip; status tones show their icon when `icon` is omitted), `delta={{ pct, goodWhen='up', label }}`, `to`, `onClick`, `footer`, `className`.
  `<StatTile label={tr(m.revenue)} value={<Money value={rev} />} icon={Wallet} delta={{ pct: 12.4, label: tr(m.vsLastMonth) }} to="reports" />`
- `ProgressBar`: `value`, `max=100`, `tone='accent'`, `label`, `showValue`, `size='md'`, `className`. Clamped; fills from the inline start.

#### form.tsx
Controls are 36px by default; `inputSize='md' | 'lg' | 'touch'` gives 36 / 44 / 56 px. Inside a `Field` they pick up id, description, invalid and required state automatically.
- `Field`: `label`, `hint`, `error`, `required`, `className`, `htmlFor`, `children` (one control).
  `<Field label={tr(m.plate)} error={err} required><Input ltr value={v} onChange={…} /></Field>`
- `useFieldControl({ id?, invalid?, describedBy?, group? })` returns `{ id, labelId, invalid, describedBy, required, inField }`, for custom controls. Pass `group: true` for non-labelable controls and use `aria-labelledby={labelId}`.
- `Input` (forwardRef to the inner `<input>`): input attributes plus `invalid`, `leading`, `trailing`, `inputSize`, `inputClassName`, `ltr`. `className` styles the bordered box.
- `Textarea` (forwardRef): textarea attributes plus `invalid`.
- `Select`: `value`, `onChange(value)`, `options: SelectOption[]` (`{ value, label, disabled? }`), `placeholder`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `name`. Native select; the placeholder shows while `value === ''`.
- `Checkbox` / `Switch`: `checked`, `onChange(checked)`, `label`, `disabled`, `className`.
- `SegmentedControl<T>`: `value`, `onChange`, `options: { value, label, icon? }[]`, `label`, `size='md'` (`'sm' | 'md' | 'touch'`), `block`, `className`. Radio group; arrow keys, Home, End.
- `NumberInput`: `value: number | null`, `onChange`, `min`, `max`, `step=1`, `decimals` (defaults to the decimals of `step`), `suffix`, `placeholder`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `autoFocus`, `name`. Reports a rounded, clamped number or `null`.
  `<NumberInput value={km} onChange={setKm} min={0} suffix={tr(m.km)} />`
- `MoneyInput`: `value: Baisa | null`, `onChange`, `min=0`, `max`, `placeholder='0.000'`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `autoFocus`, `name`. Reports integer baisa or `null`; re-formats to 3 decimals on blur.
  `<MoneyInput value={price} onChange={setPrice} />`
- `DateInput`: `value: ISODate | ''`, `onChange`, `min`, `max`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `name`.
- `SearchInput`: `value`, `onChange`, `placeholder`, `className`, `aria-label`, `autoFocus`, `inputSize`, `id`. Clear button; Escape clears.
- `BilingualInput`: `label`, `value: { ar, en }`, `onChange`, `required`, `multiline`, `error`, `hint`, `className`, `disabled`. Two inputs labelled "<label> (Arabic)" and "<label> (English)"; current language first.
  `<BilingualInput label={tr(common.name)} value={name} onChange={setName} required />`
- `QtyStepper`: `value`, `onChange`, `min=0`, `max`, `step=1`, `size='md' | 'touch'`, `label`, `className`, `disabled`.

#### Money.tsx
- `Money`: `value: Baisa`, `plain` (no currency), `tone='auto'` (negative is red; `'none'` to opt out), `strong`, `className`.
  `<Money value={invoice.total} strong />`

#### feedback.tsx
- `Alert`: `tone='info'`, `title`, `children`, `icon`, `action`, `className`. `role="status"`; `role="alert"` for bad.
- `EmptyState`: `icon`, `title`, `description`, `action`, `className`.
- `Spinner`: `size='md'` (`'sm' | 'md' | 'lg'`), `label`, `className`.
- `Skeleton`: `className` (size it, e.g. `h-4 w-40`).
- `FullPageLoader`: optional `className`. Use as the Suspense fallback.

#### misc.tsx
- `Avatar`: `name`, `size='md'` (`'sm' | 'md' | 'lg'`), `className`. `initialsOf(name)` handles Arabic and Latin names.
- `KeyValue`: `items: { label, value }[]`, `columns=2` (`1` puts label and value on one row), `dense`, `className`.
- `LanguageToggle` / `ThemeToggle`: `variant='default' | 'rail'`, `className`.
- `LiveClock`: `showDate=true`, `showSeconds=false`, `dateVariant='weekday'`, `className`. Oman time.
- `BrandMark`: `size=32`, `className`. Decorative.
- `CompanyWordmark`: `compact`, `className`. Pass `className="text-rail-ink"` on the rail.

#### `@/core/lib/hooks`
- `useNow(intervalMs = 1000): number`
- `useMediaQuery(query): boolean`
- `useDebouncedValue(value, delayMs = 250)`
- `useDisclosure(initial = false)` returns `{ open, show, hide, toggle }` with stable callbacks
- `useEscapeKey(handler, enabled = true)`; skips events already `defaultPrevented`
- `useClickOutside(ref, handler, enabled = true)`; listens to mousedown and touchstart
- `useDocumentTitle(title)`; sets `"<title> | <company short name>"` and restores on unmount

<!-- source: ui-overlays -->
### Overlays, tables and complex inputs (`@/core/ui`, `@/core/lib/csv`)
Live usage: `src/core/ui/GalleryOverlays.tsx` at `/__kit/overlays`.

#### Modal.tsx
- `Modal({ open, onClose, title, description?, size?: 'sm'|'md'|'lg'|'xl'|'full' = 'md', footer?, children, dismissible? = true, initialFocusRef?, className? })`
  - Focus goes to `initialFocusRef`, else `[data-autofocus]`, else the first control in the body. Escape and backdrop close unless `dismissible={false}`; the X always closes.
  - md/lg/xl are bottom sheets below `sm`. Children unmount when closed, so form state resets.
  - `<Modal open={o} onClose={close} title={tr(m.newTrip)} footer={<Button variant="primary" type="submit" form={id}>…</Button>}><form id={id}>…</form></Modal>`
- `Drawer({ open, onClose, title, description?, footer?, children, width?: 'md'|'lg'|'xl' = 'md', side?: 'end'|'start' = 'end' })` — side panel from the logical edge; full width on phones.
- `ConfirmDialog({ open, title, message?, confirmLabel?, cancelLabel?, tone?: 'default'|'danger', busy?, onConfirm, onCancel })`
  - `danger` focuses Cancel first. `busy` shows a spinner and blocks closing. Labels default to Confirm / Cancel in the current language.
- `OverlaySectorContext` — `createContext<string | null>`; the shell can provide the workspace id. Without it the first `[data-sector]` in the document is used.
- `OverlayPortal({ children, floating? })`, `useOverlaySector()` — for custom popovers. `floating` layers may hold focus while a modal is open.
- Overlays nest: only the topmost reacts to Escape and Tab; page scroll is locked until the last one closes. In tests, closing is synchronous and `getByRole('dialog')` works.

#### Tabs.tsx
- `interface TabItem<T extends string> { id: T; label: string; icon?: LucideIcon; badge?: ReactNode; disabled?: boolean }`
- `Tabs<T>({ tabs, value, onChange, label, variant?: 'underline'|'pills', size?: 'md'|'touch', panelId?, className? })`
  - The caller renders the panel. Arrow keys select and are mirrored in Arabic.
  - `<Tabs label={tr(m.views)} tabs={tabs} value={tab} onChange={setTab} />`

#### DataTable.tsx
- `interface Column<T> { key; header: string; cell(row, index); sortValue?(row); align?: 'start'|'end'|'center'; hideBelow?: 'sm'|'md'|'lg'|'xl'; className?; footer? }`
  - `align: 'end'` is the numeric alignment: tabular figures, flush right in both languages so decimals line up. Use it for money and numbers, not for action columns.
- `DataTable<T>({ columns, rows, rowKey, onRowClick?, search?: { placeholder?, text(row) }, toolbar?, pageSize? = 15 (0 = off), initialSort?, empty?, dense?, caption?, rowClassName?, csv?: { filename, headers, row(row) }, bare?, maxHeight?, className? })`
  - Framed (border and surface) by default. Pass `bare` inside `<Panel padding="none">`.
  - `maxHeight="24rem"` pins the header and the totals row while rows scroll.
  - Sort cycles ascending, descending, off. Blank values sort last.
  - The page resets when the set of row keys changes, not on a new array identity.
  - Clicks on buttons, links or menus inside a row do not fire `onRowClick`.
  - CSV exports the filtered, sorted rows from all pages.
  - `<DataTable caption={…} columns={cols} rows={rows} rowKey={(r) => r.id} search={{ text: (r) => `${r.number} ${r.name_ar} ${r.name_en}` }} />`
- `normalizeSearchText(text)`, `matchesSearch(text, query)` — Arabic-friendly folding (hamza, alef, ya, ta marbuta, diacritics, Eastern digits, case) for custom filters.

#### Toast.tsx
- `<ToastProvider>` — mount once near the app root.
- `useToast(): ToastApi` — `success | error | info | warn(message, { description?, durationMs?, id? }): string` and `dismiss(id?)`.
  - Default 4 s, errors 7 s, `durationMs: 0` is sticky. The same `id` replaces the toast on screen. At most 4 are visible.
  - Outside a provider it is a no-op API that warns once.
  - `toast.success(tr(m.waybillCreated), { description: wb.number })`

#### DropdownMenu.tsx
- `type MenuItem = { id; label; icon?; onSelect; tone?: 'default'|'danger'; disabled?; hidden?; hint? } | { separator: true; id? }`
- `DropdownMenu({ trigger: ReactElement, items, label, align?: 'start'|'end' = 'end', className? })`
  - The trigger must pass `onClick`, `onKeyDown` and `aria-*` to a DOM element (`Button` and `IconButton` do).
  - The menu closes and focus returns to the trigger before `onSelect` runs, so it is safe to open a Modal from it.
  - `<DropdownMenu label={…} trigger={<IconButton icon={Ellipsis} label={…} />} items={items} />`

#### Combobox.tsx
- `interface ComboOption { value: string; label: string; hint?: string; disabled?: boolean }`
- `Combobox({ options, value: string | null, onChange, placeholder?, emptyText?, clearable?, disabled?, invalid?, id?, className?, 'aria-label'?, inputSize?: 'md'|'lg'|'touch' })`
  - Put it inside `<Field>` for the label, error and description. Searches label and hint.
  - Typed text that is not chosen is discarded on blur, unless it names exactly one option.
  - `<Field label={tr(m.item)}><Combobox options={opts} value={id} onChange={setId} clearable /></Field>`

#### Stepper.tsx
- `interface PipelineStep { id; label; caption?; icon? }`
- `StatusPipeline({ steps, current, label, size?: 'sm'|'md', orientation?: 'horizontal'|'vertical', tone?: Tone = 'accent', className? })`
  - An unknown `current` shows every step as upcoming. Use `tone="good"` for a finished flow.

#### PinPad.tsx
- `PinPad({ length? = 4, onComplete(pin), error?, disabled?, busy?, label?, resetKey?, size?: 'md'|'lg', autoFocus?, className? })`
  - Calls `onComplete` once, then locks until `error` is set (pad empties, message shown) or `resetKey` changes.
  - Set `busy` during async checks, and set `error` back to `null` on success.
  - Test ids: `pin-key-0` … `pin-key-9`, `pin-key-clear`, `pin-key-back`.

#### SignaturePad.tsx
- `SignaturePad({ value?: string | null, onChange(dataUrl | null), height? = 160, label?, disabled?, className? })`
  - Emits a PNG data URL (dark ink on white) after each stroke and `null` on Clear. Display it with `<img src>`.

#### lib/csv.ts
- `toCsv(headers, rows): string` — RFC 4180 quoting, CRLF. Formula-like text cells are prefixed with `'`.
- `downloadCsv(filename, headers, rows): void` — UTF-8 with BOM; `.csv` is appended if missing.

<!-- source: review:charts -->
## Chart kit: `@/core/charts`

Responsive inline-SVG charts. Callers pass translated labels and formatters; the kit handles RTL, dark mode, tooltips, keyboard traversal, empty state and the table twin. Colours live in `charts.css`.

### Data
- `ChartColor = 1…8 | 'accent' | 'good' | 'warn' | 'bad' | 'neutral'`. 1–8 are identity slots in fixed order; `good/warn/bad` only for series that mean a state; `neutral` is the "Other" grey.
- `ChartSeries { id; label; color? }`. Without `color`, the slot of its position. Colour follows `id`: survivors of a filter keep theirs.
- `ChartDatum { label; values: Record<seriesId, number>; key? }`. A missing or non-finite value is "no value", never 0.
- `ValueFormat = (v: number) => string`.

### Components

**BarChart**
- `data`, `series`, `ariaLabel` (required)
- `mode?: 'grouped' | 'stacked'`, `orientation?: 'vertical' | 'horizontal'`
- `height?` (min 56; default 260, or 32px per row when horizontal)
- `valueFormat?` (axis and bar-end labels), `tooltipFormat?`
- `showValues?` (dropped as a set where they do not fit), `maxBars?` (tail folds into "Other (n)", key `CHART_OTHER_KEY`)
- `onSelect?(datum)`, `legend?: boolean`, `className?`
- `<BarChart data={rows} series={series} valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.aria)} />`

**LineChart**
- `data`, `series`, `ariaLabel` (required)
- `area?`, `height?` (min 56, default 260), `valueFormat?`, `tooltipFormat?`
- `yMin?` (start the axis here instead of 0), `legend?`, `endLabels?` (default true, for 2–4 lines ending apart), `className?`
- `<LineChart data={days} series={[{ id: 'rev', label, color: 'accent' }]} area tooltipFormat={money} ariaLabel={…} />`

**Sparkline**
- `values`, `ariaLabel` (required); `color?` (default accent), `width?` (96), `height?` (32), `area?`, `className?`
- No hover layer; the row carries the number.
- `<Sparkline values={trips} ariaLabel={tr(m.trend, { n })} />`

**HeatmapChart**
- `rows`, `columns`, `values[row][col]`, `ariaLabel` (required)
- `valueFormat?`, `cellHeight?` (24), `legendLabel?: { low, high }`, `scale?: 'sequential' | 'diverging'`, `className?`
- Missing values draw hollow and add a "No value" key.
- `<HeatmapChart rows={weekdays} columns={hours} values={grid} legendLabel={{ low, high }} ariaLabel={…} />`

**ShareBar** (use instead of a pie)
- `segments: { id; label; value; color? }[]`, `ariaLabel` (required)
- `valueFormat?`, `height?` (4–28, default 8; from 24 the blocks print their share), `showLegend?`, `className?`
- Past eight parts the tail folds into one neutral "Other (n)" (`SHARE_OTHER_ID`).
- `<ShareBar segments={mix} valueFormat={money} ariaLabel={…} />`

**Meter**
- `value`, `label` (required)
- `max?` (100), `target?`, `valueLabel?`, `targetLabel?`, `tone?: 'accent' | 'good' | 'warn' | 'bad'`, `size?: 'sm' | 'md'`, `className?`
- A value or target past `max` stretches the scale and marks the limit.
- `<Meter label={…} value={78} target={85} />`

**ChartCard**
- `title`, `children` (required)
- `subtitle?`, `actions?` (export or print, not filters), `legend?: ChartSeries[]`, `table?: { headers; rows }` (adds "View as table"), `footer?`, `className?`
- `<ChartCard title={…} legend={series} table={chartTable(rows, series, { categoryHeader, format: money })}>…</ChartCard>`

**ChartLegend**
- `series` (required); `mark?: 'box' | 'line'`, `className?`

### Helpers
- Colour: `chartColorVar(color, index)`, `chartOnColorVar`, `resolveChartColor`, `pinSeriesColors(series)` (only when several charts must share an entity's colour), `createSeriesColorMemory()`, `CHART_SLOT_COUNT`.
- Table: `chartTable(data, series, { categoryHeader, format?, total? })`.
- Formats: `formatAxisOMR` (baisa in, rials out: 0 / 2,500 / 12.5K), `formatAxis`, `formatCompact`, `formatValue`, `axisAware((value, reach, step?) => string)`.
- Layout maths: `valueScale`, `bandCenter`, `pointPosition`, `barGeometry`, `labelStride`, `heatScale`, `roundShares`.
- Types: every `*Props`, `ShareSegment`, `MeterTone`, `HeatScale`, `ChartTable`, `LegendMark`, `ValueFormat`, `AxisAwareFormat`, `ValueScale`, `ValueScaleOptions`, `SeriesColorMemory`.

### Rules for callers
- Money: `valueFormat={formatAxisOMR}` and `tooltipFormat={money}`. Do not use `formatCompactOMR` on axes.
- At most 8 series. Bar and line charts paint a 9th in grey; fold or facet instead.
- Never mix `good/warn/bad` with slots 1–8 in one chart.
- One value axis per chart. Filters go in one row above the charts, not in `actions`.
- Pass `table` so every chart has its accessible twin.
- Texture is off by default; print and forced colours switch it on, as does `data-chart-texture="on"` on an ancestor.

<!-- source: review:print -->
## Print kit — `@/core/print`

Bilingual A4 documents and 80 mm thermal slips, printed through the browser. Sheets are fixed left-to-right paper (English left, Arabic right), always dark ink on white, whatever the UI language or theme.

```ts
interface BiText { en: string; ar: string }
type PaperSize = 'a4' | 'receipt80'
```

### Printing

| Export | Props / signature | Use |
| --- | --- | --- |
| `PrintPreview` | `open`, `onClose`, `title: string`, `paper?: PaperSize` (default `'a4'`), `children`, `fileName?` (PDF name; becomes `document.title` while printing), `onPrinted?` (print dialog closed) | `<PrintPreview open={open} onClose={close} title="Tax invoice INV-1" fileName="INV-1"><DocumentSheet …/></PrintPreview>` |
| `usePrint()` | `{ print(opts?: { paper?: PaperSize; fileName?: string }) }` — prints the mounted preview | `const { print } = usePrint(); print()` |
| `printNow(node, opts?)` | `opts: { paper?, fileName?, onPrinted? }` → `Promise<void>`; prints without a preview. The node is mounted in its own React root, so it must not rely on context. | `await printNow(<ThermalReceipt …/>, { paper: 'receipt80', fileName: 'RC-1' })` |
| `PaperFit` | `children`, `zoom?: number \| 'fit'`, `className?`, `onScale?` | Inline scaled preview: `<PaperFit><DocumentSheet …/></PaperFit>` |

- Only the document reaches the paper, however printing starts (button, Ctrl+P, browser menu).
- Pass an array to print several documents as one job: each A4 sheet starts a new page; each receipt gets a page of its own height.
- CSS utilities: `no-print` (hidden on paper), `print-only` (hidden on screen), `doc-num` (LTR isolate for numbers, codes, dates and phones inside a sheet).

### A4 documents

| Export | Props |
| --- | --- |
| `DocumentSheet` | `title: BiText`, `number`, `status?: BiText`, `branchId?` (default head office), `meta: { label: BiText; value: ReactNode }[]`, `parties?: { heading: BiText; lines: ReactNode[] }[]`, `children`, `totals?: ReactNode`, `amountInWords?: Baisa`, `notes?: BiText \| ReactNode`, `signatures?: BiText[]`, `qr?: { value; caption?: BiText }`, `footerNote?: BiText` |
| `DocTable<T>` | `columns: { key; header: BiText; cell(row, index); align?: 'start' \| 'end' \| 'center'; width? }[]`, `rows`, `rowKey(row, index)`, `footer?` (extra `<tr>`s), `dense?` |
| `DocTotals` | `totals: DocumentTotals` (from `computeTotals`), `extraRows?: { label: BiText; value: Baisa; emphasis?; negative? }[]`, `totalLabel?: BiText` |
| `DocSection` | `heading?: BiText`, `children` |
| `DocKeyValues` | `items: { label: BiText; value: ReactNode }[]`, `columns?: 2 \| 3 \| 4` |
| `Bi` | `en`, `ar`, `className?` (`'bi--inline'` keeps the pair side by side), `stacked?` |

```tsx
<DocumentSheet title={common.taxInvoice} number="INV-2026-00184" meta={meta} parties={parties}
  totals={<DocTotals totals={totals} extraRows={[{ label: common.paid, value: paid, negative: true }]} />}
  amountInWords={totals.total} signatures={[{ en: 'Received by', ar: 'استلمها' }]}>
  <DocTable columns={columns} rows={lines} rowKey={(line) => line.id} />
</DocumentSheet>
```

- Letterhead and page footer (company, C.R. 1248706, TIN 1367238) come from `@/core/company`.
- Table headers and the footer repeat on every page; rows never split.
- Totals, amount in words, notes and signatures stay on one page.

### Thermal (80 mm, 72 mm printable)

| Export | Props |
| --- | --- |
| `ThermalReceipt` | `number`, `dateTime: ISODateTime`, `lines: { name_ar; name_en; qty; unitPrice; total; modifiers?: { name_ar; name_en; price? }[]; note? }[]`, `totals: DocumentTotals`, `branchId?`, `title?: BiText` (default Tax Invoice / فاتورة ضريبية), `cashier?`, `meta?`, `tenders?: { label: BiText; amount }[]`, `change?`, `footer?: BiText`, `qr?: string`, `pricesIncludeVat?` |
| `ThermalReport` | `title: BiText`, `sections: { heading?: BiText; rows: { label: BiText; value: ReactNode; emphasis? }[] }[]`, `branchId?`, `meta?`, `footer?: BiText` |

### Helpers

| Export | Signature |
| --- | --- |
| `amountInWords(baisa, lang)` | `(Baisa, 'ar' \| 'en') => string`. `1234500` → "One thousand two hundred thirty-four Omani Rials and five hundred Baisa only" / "فقط ألف ومئتان وأربعة وثلاثون ريالاً عُمانياً وخمسمئة بيسة لا غير" |
| `QrCode` | `value`, `size?` (px, default 96), `title?`, `className?` — black on white, 4-module quiet zone |
| `CompanyMark` | `mono?`, `className?` |

Types exported: `BiText`, `BiProps`, `PaperSize`, `PrintOptions`, `PrintNowOptions`, `PrintPreviewProps`, `PaperFitProps`, `DocumentSheetProps`, `DocTableProps`, `DocTableColumn`, `DocTotalsProps`, `DocTotalsExtraRow`, `DocSectionProps`, `DocKeyValuesProps`, `DocKeyValue`, `DocParty`, `QrCodeProps`, `ThermalReceiptProps`, `ThermalReceiptLine`, `ThermalReceiptModifier`, `ThermalReportProps`, `ThermalReportSection`, `ThermalReportRow`, `ThermalMeta`.

Worked examples of every document: `src/core/print/GallerySamples.tsx` (gallery at `/__kit/print`).

<!-- source: gateway-shell -->
### `@/core/layout`

```ts
import { WorkspaceShell, useWorkspace, AccessDenied, type WorkspaceNavItem, type WorkspaceRoute, type WorkspaceShellProps } from '@/core/layout';
```

#### `WorkspaceShell(props: WorkspaceShellProps)`
Mount it as the element of `/<slug>/*`. It needs a Router and a `ToastProvider` above it (`App.tsx` provides both).
- `workspace: WorkspaceId` — `'logistics' | 'construction' | 'restaurant' | 'group'`.
- `nav: readonly WorkspaceNavItem[]` — `{ to, label: Msg, icon: LucideIcon, roles?, section?: Msg, badge?: () => number | string | null | undefined }`.
  - `to` is relative to the base; `''` is home.
  - Items with the same `section` are grouped under that heading; items without one come first.
  - `badge` is called during render inside its own component, so it may use hooks. Pass a stable module-level function. `0`, `''`, `null` and `undefined` hide the badge.
- `routes: readonly WorkspaceRoute[]` — `{ path, element, roles?, fullscreen? }`.
  - `path` is a relative react-router path (`''`, `'trips'`, `'trips/:id'`).
  - `roles` the user lacks render `<AccessDenied />`.
  - `fullscreen` removes the rail and page padding and keeps a slim top bar with a menu button.
- `homeByRole?: Partial<Record<Role, string>>` — the relative path the workspace root opens for a role. It is ignored if the role cannot open that page. Otherwise the root opens `''` if allowed, else the first nav item the role may open.

Usage: `<WorkspaceShell workspace="logistics" nav={nav} routes={routes} homeByRole={{ dispatcher: 'trips' }} />`

Pages render only their own content, starting with `<PageHeader>`. A page may call `useDocumentTitle()`; it overrides the shell's title.

#### `useWorkspace(): { workspace: WorkspaceMeta; basePath: string; path(relative: string): string }`
Only inside the shell; throws outside. `path('trips/42')` → `/logistics/trips/42`; `path('')` → the base.

#### `AccessDenied()`
Bilingual "your role does not have access" page with a button to the user's home. Works inside and outside the shell.

### Internal helpers (deep imports, used by `src/app`)
- `@/core/layout/messages` — `workspaceLabel(workspace, lang)`, `sectorCodesLabel(workspace, lang)` ("Sector S13" / "القطاعان S42 و S63").
- `@/core/layout/ErrorBoundary` — `<ErrorBoundary resetKey? fullPage?>`.
- `@/core/layout/StatusMessage` — `<StatusMessage icon title actions? tone?>`.

### Test ids
- **Landing:** `sector-card-logistics|construction|restaurant` (on the link; click this, not the card text), `executive-portal-link`, `signed-in-notice`.
- **Login:** `login-identifier`, `login-password`, `login-password-toggle`, `login-submit`, `login-tab-pin`, `login-tab-password`, `login-error` (also carries `data-error="<code>"`), `login-lock-seconds`, `demo-accounts`, `demo-use-<EMPLOYEE-ID>`, `demo-pin-<EMPLOYEE-ID>`, and the kit's `pin-key-0…9`.
- **Shell:** `sector-switcher`, `switch-to-logistics|construction|restaurant|group`, `user-menu`, `rail-toggle` (desktop), `nav-menu-button` (under 1024px and on fullscreen routes). Sign out and Reset demo data are `role="menuitem"` by name. Main area is `#workspace-main`.

### Routes
`/`, `/login/logistics|construction|restaurants-cafe|group`, `/<slug>/*`, `/track/:code`, `/__kit/:section?`; anything else is NotFound.
