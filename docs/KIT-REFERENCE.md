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

Options added after the kit review (they are not repeated in the sections below):

- `TabItem.testId`, `SegmentedOption.testId` and action `MenuItem.testId` render as `data-testid`.
- `DropdownMenu` items: `flipIcon` mirrors a directional icon in Arabic; `{ header: ReactNode }` is a
  non-interactive block (for example who is signed in) that arrow keys skip.
- `@/core/auth`: `pinLockSecondsRemaining(workspace)` gives the sign-in PIN pad's lock countdown.
- `@/core/auth`: approval PINs lock for a minute after five wrong attempts in a department. While locked,
  `verifyManagerPin` (and every action that takes a `managerPin`) refuses even a correct PIN;
  `approvalPinLockSecondsRemaining(workspace)` gives the countdown to show beside the pad.
- `@/core/lib/persist`: `useStorageProblem()` returns `'full'` or `'unavailable'` when the browser refuses to
  save; document numbers and settings are shared between windows on one device.
- `@/core/date`: `arabicDays(count)` returns a day count with the correct Arabic plural.
- `formatOMR(…, 'ar')` and `money()` end the Arabic label with a right-to-left mark, so the string can be placed
  inside a left-to-right `num` span, a chart tooltip or a printed cell as it is.

<!-- source: ui-kit-review -->
### UI kit: import from `@/core/ui` (hooks from `@/core/lib/hooks`, CSV from `@/core/lib/csv`)

Sizes: controls `md` 36 / `lg` 44 / `touch` 56 px; buttons add `sm` 32 px. Lines marked **(changed)** differ from the builders' notes.

#### Button.tsx
- `Button` (forwardRef): `variant='secondary'` (`primary|secondary|outline|ghost|danger`), `size='md'`, `icon`, `iconEnd`, `flipIcon`, `loading`, `block`, plus button attributes; `type` defaults to `button`. `<Button variant="primary" icon={Plus} onClick={create}>{tr(m.createWaybill)}</Button>`
- `IconButton` (forwardRef): `icon`, `label` (aria-label and title), `variant='ghost'`, `size`, `flipIcon`. `<IconButton icon={Printer} label={tr(common.print)} onClick={print} />`
- `LinkButton`: `to`, `variant`, `size`, `icon`, `iconEnd`, `flipIcon`, `block`, `className`, `state`, `target`, `replace`, `onClick`, `aria-label`. `<LinkButton to="trips/new" variant="primary">…</LinkButton>`
- `buttonClasses({ variant, size, block })` returns the class string.

#### Badge.tsx
- `Tone = 'neutral'|'accent'|'good'|'warn'|'bad'|'info'`; `TONE_SOFT`, `TONE_TEXT`, `TONE_ICON`, `toneIcon(tone)`.
- `Badge`: `tone`, `icon` (`false` hides the status icon), `size` (`sm|md`), `title`, `className`. `<Badge tone="good">{tr(common.approved)}</Badge>`
- `ExpiryBadge`: `date`, `warnDays=30`, `criticalDays=7`, `showDate`, `size`, `className`; renders "—" without a date. `<ExpiryBadge date={vehicle.mulkiyaExpiry} showDate />`

#### Panel.tsx
- `Panel`: `title`, `subtitle`, `actions`, `padding` (`none|sm|md`), `className`, `bodyClassName`, `id`. **(changed)** actions that would squeeze the title below 10rem wrap underneath. `<Panel title={tr(m.fleet)} padding="none"><DataTable bare … /></Panel>`
- `PageHeader`: `title`, `subtitle`, `actions`, `back={{ to, label }}`, `meta`, `className`. `<PageHeader title={tr(m.trips)} actions={…} />`

#### StatTile.tsx
- `StatTile`: `label`, `value`, `hint`, `icon`, `tone`, `delta={{ pct, goodWhen, label }}`, `to`, `onClick`, `footer`, `className`. `<StatTile label={tr(m.revenue)} value={<Money value={v} />} delta={{ pct: 12.4 }} />`
- `ProgressBar`: `value`, `max=100`, `tone`, `label`, `showValue`, `size`, `className`. `<ProgressBar value={18} max={22} label={tr(m.assigned)} showValue />`

#### form.tsx
- `Field`: `label`, `hint`, `error`, `required`, `className`, `htmlFor`; one control inside, wired by context. `<Field label={tr(m.plate)} error={err}><Input ltr … /></Field>`
- `useFieldControl({ id, invalid, describedBy, group })`: wiring for custom controls.
- `Input` (forwardRef): input attributes plus `invalid`, `leading`, `trailing`, `inputSize`, `inputClassName` (inner input; `className` styles the box), `ltr` (plates, document numbers, phones).
- `Textarea` (forwardRef): textarea attributes plus `invalid`.
- `Select`: `value`, `onChange(value)`, `options: { value, label, disabled? }[]`, `placeholder`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `name`.
- `Checkbox` / `Switch`: `checked`, `onChange(checked)`, `label`, `disabled`, `className`.
- `SegmentedControl<T>`: `value`, `onChange`, `options: { value, label, icon? }[]`, `label`, `size` (`sm|md|touch`), `block`, `className`. **(changed)** on narrow screens the padding closes up before a label truncates.
- `NumberInput`: `value: number|null`, `onChange`, `min`, `max`, `step=1`, `decimals`, `suffix`, `placeholder`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `autoFocus`, `name`. Clamps and rounds.
- `MoneyInput`: `value: Baisa|null`, `onChange`, `min=0`, `max`, `placeholder='0.000'`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `autoFocus`, `name`. **(changed)** accepts Latin, Arabic-Indic and Persian/Urdu digits and amounts pasted with `OMR` / `RO` / `ر.ع.`. `<MoneyInput value={price} onChange={setPrice} max={balance} />`
- **(changed)** `NumberInput` and `MoneyInput` re-format on blur **and on Enter**, so the field always shows what is submitted.
- `DateInput`: `value: ISODate|''`, `onChange`, `min`, `max`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`, `name`. **(changed)** mirrored in the Arabic interface when the browser forces LTR.
- `SearchInput`: `value`, `onChange`, `placeholder`, `className`, `aria-label`, `autoFocus`, `inputSize`, `id`; Escape clears. **(changed)** 48 px clear target on `touch`.
- `BilingualInput`: `label`, `value: { ar, en }`, `onChange`, `required`, `multiline`, `error`, `hint`, `className`, `disabled`.
- `QtyStepper`: `value`, `onChange`, `min=0`, `max`, `step=1`, `size` (`md|touch`), `label`, `className`, `disabled`.
- **(new)** `ADORNMENT_BUTTON: Record<'md'|'lg'|'touch', string>`: size classes (24 / 32 / 48 px) for a button placed in an `Input`'s `trailing` slot.

#### Money.tsx, feedback.tsx, misc.tsx
- `Money`: `value: Baisa`, `plain`, `tone='auto'` (negative in the bad tone), `strong`, `className`. `<Money value={total} strong />`
- `Alert`: `tone='info'`, `title`, `icon`, `action`, `className`; `role="alert"` only for `bad`.
- `EmptyState`: `icon`, `title`, `description`, `action`, `className`.
- `Spinner`: `size`, `label`, `className`. `Skeleton`: `className`. `FullPageLoader`: `className?`.
- `Avatar`: `name`, `size`, `className`; `initialsOf(name)`.
- `KeyValue`: `items: { label, value }[]`, `columns=2` (`1|2|3|4`), `dense`, `className`. **(changed)** `columns={1}` puts values in a column at the inline end, flush right in both languages; use it for totals blocks so amounts line up on their decimals.
- `LanguageToggle` / `ThemeToggle`: `variant` (`default|rail`), `className`.
- `LiveClock`: `showDate=true`, `showSeconds`, `dateVariant`, `className`.
- `BrandMark`: `size=32`, `className`. `CompanyWordmark`: `compact`, `className`.

#### Modal.tsx
- `Modal`: `open`, `onClose`, `title`, `description`, `size='md'` (`sm|md|lg|xl|full`), `footer`, `dismissible=true`, `initialFocusRef`, `className`. To submit a form with Enter when the buttons are in `footer`, give the form an `id` and use `<Button type="submit" form={id}>`.
- `Drawer`: `open`, `onClose`, `title`, `description`, `footer`, `width` (`md|lg|xl`), `side='end'` (left edge in Arabic).
- `ConfirmDialog`: `open`, `title`, `message`, `confirmLabel`, `cancelLabel`, `tone` (`default|danger`), `busy`, `onConfirm`, `onCancel`.
- `OverlaySectorContext`, `useOverlaySector()`, `OverlayPortal({ children, floating })`.
- **(changed)** conditional rendering (`{row && <Drawer open … />}`) is safe; focus returns to the trigger under StrictMode too.

#### Tabs.tsx, DataTable.tsx
- `Tabs<T>`: `tabs: TabItem<T>[]` (`id`, `label`, `icon`, `badge`, `disabled`), `value`, `onChange`, `label`, `variant` (`underline|pills`), `size` (`md|touch`), `panelId`, `className`.
- `DataTable<T>`: `columns: Column<T>[]`, `rows`, `rowKey`, `onRowClick`, `search={{ placeholder, text }}`, `toolbar`, `pageSize=15` (0 disables), `initialSort`, `empty`, `dense`, `caption`, `rowClassName`, `csv={{ filename, headers, row }}`, `bare` (inside `Panel padding="none"`), `maxHeight`, `className`.
- `Column<T>`: `key`, `header`, `cell(row, index)`, `sortValue`, `align` (`end` is flush right in both languages, for numbers), `hideBelow`, `className`, `footer`.
- **(changed)** dialogs, menus and comboboxes rendered inside a cell no longer trigger `onRowClick`.
- `normalizeSearchText(text)`, `matchesSearch(text, query)`.

#### Toast.tsx, DropdownMenu.tsx, Combobox.tsx
- `ToastProvider` (mounted once in `App.tsx`); `useToast()` returns `{ success, error, info, warn, dismiss }`; each takes `(message, { description, durationMs, id })` and returns the toast id. `toast.success(tr(m.waybillCreated))`. **(changed)** nothing is dismissed while the pointer rests on the stack.
- `DropdownMenu`: `trigger` (one element), `items: MenuItem[]` (`{ id, label, icon, onSelect, tone, disabled, hidden, hint }` or `{ separator: true }`), `label`, `align` (`start|end`), `className`.
- `Combobox`: `options: { value, label, hint, disabled }[]`, `value: string|null`, `onChange`, `placeholder`, `emptyText`, `clearable`, `disabled`, `invalid`, `id`, `className`, `aria-label`, `inputSize`. Renders at most 50 matches. **(changed)** Enter never submits the form while the list is open; focus stays in the field after Clear.

#### Stepper.tsx, PinPad.tsx, SignaturePad.tsx
- `StatusPipeline`: `steps: { id, label, caption, icon }[]`, `current`, `label`, `size` (`sm|md`), `orientation` (`horizontal|vertical`), `tone`, `className`.
- `PinPad`: `length=4`, `onComplete(pin)`, `error`, `disabled`, `busy`, `label`, `resetKey`, `size` (`md|lg`), `autoFocus`, `className`. `onComplete` fires once, then the pad locks until `error` is set or `resetKey` changes. Set `busy` during an async check and reset `error` to `null` on success.
- `SignaturePad`: `value` (PNG data URL), `onChange(dataUrl|null)`, `height=160`, `label`, `disabled`, `className`. **(changed)** a saved `value` is drawn under StrictMode and when a hidden pad becomes visible.

#### Hooks (`@/core/lib/hooks`)
- `useNow(intervalMs=1000)`, `useMediaQuery(query)`, `useDebouncedValue(value, delayMs=250)`, `useDisclosure(initial)` returning `{ open, show, hide, toggle }`.
- `useDocumentTitle(title)`: appends ` | <company short name>`; pass only the page name.
- `useEscapeKey(handler, enabled=true)`. **(changed)** listens on `window`; a control that handled Escape, or an open kit overlay, takes the key first.
- `useClickOutside(ref, handler, enabled=true)`. **(changed)** one call per tap; a press inside a kit menu, listbox, dialog or toast drawn above the element is not "outside".

#### CSV (`@/core/lib/csv`)
- `toCsv(headers, rows)`: RFC 4180, CRLF, formula cells neutralised.
- `downloadCsv(filename, headers, rows)`: UTF-8 with BOM.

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
