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
- Sessions belong to a browser window (`sessionStorage`); the user list belongs to the device. A new window
  starts with the latest sign-in; "Switch user" in the account menu opens the department sign-in
  (`/login/<slug>?switch=1`) so another person takes over that window only; signing out reaches every window of
  the same person. Wrong-password and wrong-PIN locks are kept on the device and survive a reload.
- Shell test ids: `user-menu`, `user-menu-identity`, `user-menu-switch-user`, `user-menu-reset-demo`,
  `user-menu-sign-out`, `topbar-department`. Keep `user-menu` reachable on every screen, fullscreen ones
  included, and never add a catch-all route inside a workspace (unknown addresses must fall through to the
  shell's "Page not found").
- Redirect to a lazily loaded page with `Redirect` from `@/core/layout/Redirect`, not a bare `<Navigate>`, so
  the screen is not empty while the page loads.
- Branches (`@/core/company`): `name_*` is the premises name ("Muscat Branch (Branch 1)"), `place_*` the town
  or district, `address_*` the full address.
- Filters kept in the address bar: `useQueryParams()` / `useQueryUpdate()` from `@/core/lib/query`. Do not use
  react-router's `setSearchParams((current) => …)` for them: it drops the first of two quick changes.
- Bringing something into view: `scrollToInPage(element)` from `@/core/lib/scroll`, never
  `element.scrollIntoView()` (it scrolls the document and pushes the top bar away).
- `DocText` (`@/core/ui`) shows free text written by a department (audit summaries, ledger memos) with its
  document numbers and ISO dates kept whole and left to right inside Arabic.
- `Drawer` takes `initialFocusRef`, like `Modal`. Toasts move to the top of the screen while a dialog or drawer
  is open, so they never cover its action row.
- `StatTile` delta: `unit: 'points'` for the change of a rate (percentage points). `LinkButton` takes `testId`.
  `KeyValue columns={1}` lets a long label wrap. `Combobox` lists options that start with the typed text first.
- The shell's page area and `DataTable`'s scroller are positioned boxes, so visually hidden text inside a page
  never makes the document taller or wider than the window.
- `formatDate(value, lang, 'short')` is `13/12/2026` in both languages and carries no direction marks, so it
  is safe inside a `num` span. The `medium` / `long` / `weekday` forms contain Arabic month names: leave those
  outside `num`.
- `RadioGroup` (`@/core/ui`): one choice out of a few options that are read in full, each with an optional
  `hint` line; inside a `Field` it takes the field's label. Use it where a native radio was used.
- `MoneyInput` has `onUnreadableChange(unreadable)`: text that is not an amount and an empty field both give
  `null`, and this tells them apart so a form can refuse to save.
- `BilingualInput required="either"` marks only the interface-language input, for records whose store accepts
  one language and mirrors it.
- `ProgressBar` takes `aria-label` for a bar without a visible label (table cells).
- `Combobox` truncates a long option `hint` instead of squeezing the label.
- `DataTable` column `footer` may be a function `(rows) => ReactNode`; it receives the rows left after the
  search box (all pages), so a total follows the filter.
- `ltr(text)` from `@/core/i18n` keeps a percentage, code or number whole and left to right inside an Arabic
  sentence or label (`tr(m.margin, { pct: ltr(pct(57.6)) })`). `common.vatPct` already isolates its rate.
- Touch screens (toasts always appear at the top there, clear of a till's bottom buttons): fullscreen routes (POS, kitchen display) turn on the kit's touch mode automatically
  (`useTouchUi()` from `@/core/ui` does it for any other screen). In touch mode dialog titles and close buttons,
  confirm-dialog buttons, toasts, field labels / hints / errors, badges, empty-state descriptions and alerts grow
  to the 15px / 48px floor; a screen's own adjustments use the `touch-ui:` variant (`touch-ui:h-12`).
- `QtyStepper size="lg"` is 48px. `SegmentedOption.disabled` shows an option that cannot be chosen (arrow keys
  skip it). `ExpiryBadge kind="due"` words a payment or task date ("3 days overdue", "Due in 5 days", "Not due
  yet"); `formatDueIn(date, lang)` from `@/core/date` gives the same text.
- `DataTable` column `hideBelowWidth: 640 | 768 | 896 | 1024 | 1152 | 1280` hides a column when the TABLE is narrower than
  that (a container query), so wide registers adapt to the sidebar and side panels, not only to the window.
- `TimeInput` (24-hour `"HH:MM"`, typed `1430` or Arabic-Indic digits) and `DateTimeInput` (date + time in Oman time,
  giving one ISO instant; `label` names both parts). Use them instead of a browser `type="time"` field, which shows a
  12-hour clock in some locales.
- `Slider` (`@/core/ui`): a labelled range for percent complete and similar, in the accent colour, 44px tall, filling
  from the inline start; pass `valueText` for what a screen reader says. Use it instead of a native `type="range"`.
- `NumberInput` with decimals reads a decimal comma (`7,5` → 7.5). `toPlainNumberText(text)` (`@/core/ui`) turns Arabic-Indic and
  Persian digits into Latin ones and drops direction marks, for PIN, phone or code fields read from a plain `Input`.
  `DocText` also keeps percentages (`5%`, `7.5%`) left to right inside Arabic text.
- Printed A4 pages carry the page number ("2 / 3") at the foot of every page and, when one document is printed, its
  document number at the other side, so a continuation page always says what it belongs to.
- `LineChart marks={[{ index, tone: 'warn' | 'bad', seriesId? }]}` flags points (a low-efficiency fill, a late delivery) with a
  ringed status-coloured dot, consecutive ones included; say what the flag means beside the chart and in its table.
- `parseOMR` / `MoneyInput` refuse misplaced thousands separators (`1,2,3`). Toast text keeps document numbers whole.
- Branches a department opens in the app: `registerBranchLookup((id) => Branch | undefined)` from `@/core/company` makes
  `getBranch` (and every letterhead, receipt and report printed with that `branchId`) use the branch's own name, address
  and licence instead of the head office's.
- Toasts: `action: { label, onClick }` adds one button (an "Undo"); while a drawer is open toasts sit at the inline
  start, clear of its header. Receipt fact rows give labels up to 40% of the width before they wrap.
- `DateInput` is written day/month/year (`13/12/2026`) in both languages, whatever language the browser uses; it accepts
  typing (day first, Arabic-Indic digits, or ISO) and the browser's calendar from the button at its end (Alt+Down). The value
  is still `YYYY-MM-DD`. In tests: `fill('13/12/2026')` or `fill('2026-12-13')`; `inputValue()` returns `13/12/2026`.
  `parseDateText` and `formatDayMonthYear` are exported.
- `PrintPreview toolbar={…}` puts controls (an A4 / 80 mm switch) in the preview's toolbar. `DocTotals
  hideSubtotal` leaves out the "Subtotal" row when it only repeats the total.
- Printed documents: a `signatures` entry may be `{ caption, name?, image? }` (`DocSignature`) to print the
  signer's name under the line and a captured signature above it, in the document's usual closing block.
- Look (quiet-luxury redesign): dark theme by default, gold accent everywhere, `num` / `tabular` set in JetBrains Mono.
  `PageHeader eyebrow` puts a gold micro-label above the title; `micro-label` (`src/index.css`) is the only all-caps style
  and switches itself off in Arabic. `Badge` without an icon leads with a dot of its tone. The shell's top bar shows the
  breadcrumb (department, then the current page from the navigation item); the sidebar ends with the system-status
  pill (`data-testid="system-status"`, `data-problem="none" | "full" | "unavailable"`, from `useStorageProblem()`).
  Kit control heights: inputs and `md` buttons 42px, `lg` 48px, `touch` 56px.
  A `StatTile`'s figure carries the style-free class `stat-value` (read it in tests instead of a font-weight class).
  `micro-label` is set in small capitals, so its text stays in sentence case in the DOM and in `innerText`.
  In Arabic, `num` / `tabular` keep the mono face for digits only (Arabic words and spaces stay in Plex) and are not
  tracked; mark a fragment in the other script with `lang` (e.g. the Arabic plate on an English screen).
  `DataTable` column headers stay in the label face over `align: 'end'` columns; `StatTile` labels up to 44 characters
  are micro-labels. `NumberInput` / `DateInput` report every keystroke through `onChange`, even one equal to the
  current `value` (the parent may have just cleared it), so keep `onChange` handlers idempotent.
  Dialog and drawer backdrops are tinted (`--overlay`) but never blurred: a full-screen `backdrop-filter` is redrawn every
  frame and made dialogs lag on modest machines. Keep `glass` (blur) for the top bar only; `DataTable` sticky headers
  and totals use `glass-cell` (near-opaque, no blur) and toasts are opaque.
- End-to-end tests: `npx playwright test --trace off` (Chromium; `e2e/helpers.ts` has `signIn`,
  `signInWithPin`, `signOut`, `setLang`, `readSession`). Run a suite on a private server with
  `E2E_PORT=<free port> npx playwright test e2e/<name>.spec.ts --trace off` when others may be running theirs.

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

<!-- source: gateway-review -->
#### End-to-end tests
Run: `npx playwright test --trace off` (starts or reuses Vite on port 4317). If the browser is not found: `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --trace off`.

##### `e2e/helpers.ts`
- `setLang(page, lang: 'ar' | 'en', theme: 'light' | 'dark' = 'light')` — before the first `goto` it seeds the first page load only; on an open page it applies and reloads. `await setLang(page, 'en')`
- `openLogin(page, slug)` — opens `/login/<slug>` and waits until it is ready.
- `loginReady(page)` — waits for the login form or its tabs; call before inspecting the tabs.
- `submitCredentials(page, identifier, password)` — fills and submits on the open login page; no assumption about the outcome.
- `signIn(page, slug, identifier, password)` — opens the login page, submits, and expects the workspace. `await signIn(page, 'logistics', 'LG-1002', 'Dispatch@2026')`
- `enterPin(page, pin)` / `signInWithPin(page, pin, slug = 'restaurants-cafe')`.
- `signOut(page)` — through the account menu; ends on the login page.
- `expectInWorkspace(page, slug)` — address, `data-sector`, `#workspace-main` and `user-menu`.
- `readSession(page)` — `{ userId, workspace, method, startedAt } | null` from storage.
- `workspaceUrl(slug)` / `loginUrl(slug)` — RegExps for `toHaveURL`.
- Data: `OWNER`, `STAFF[slug]` (first entry is the manager), `WORKSPACES[slug]` (`id`, `name.en`, `name.ar`), `SLUGS`, `DEPARTMENT_SLUGS`, `userIdOf(account)`.
- Types: `Lang`, `Theme`, `Slug`, `WorkspaceId`, `Account`, `StoredSession`.

#### `@/core/layout` (public contract unchanged)
- `WorkspaceShell`, `useWorkspace`, `AccessDenied`, `WorkspaceNavItem`, `WorkspaceRoute`, `WorkspaceShellProps` — as before.
- Behaviour added:
  - the login redirect state `from` now carries path, query and fragment;
  - the workspace root of a role with a `homeByRole` page shows a loader and marks that page current until it loads;
  - the drawer closes when one of its links is followed.

#### Internal, by deep import
- `@/core/layout/Redirect` — `<Redirect to state? />`: a replacing `<Navigate>` that shows the full-page loader until the next screen has loaded. Use it instead of a bare `<Navigate>` for redirects between lazily loaded screens.
- `@/core/layout/ErrorBoundary` — `fullPage` now also renders a "Back to sector selection" link.
- `src/app/pages/login/returnPath.ts` — `returnPath(state, basePath): string`: the remembered address if it lies inside the workspace, otherwise the base path.

#### Test ids added
- Shell: `user-menu-sign-out`, `user-menu-reset-demo`, `user-menu-identity`, `topbar-department`.
- Existing ids are unchanged. `login-tab-pin` and `login-tab-password` now come from the kit's `testId`.
