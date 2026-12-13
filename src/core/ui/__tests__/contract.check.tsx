/**
 * Compile-time contract test for the UI kit.
 *
 * Nothing here runs: the file only has to type-check (`npx tsc --noEmit -p tsconfig.core.json`).
 * It pins every export and prop that the sector teams build on, in two ways:
 *
 *  1. `Brief*` types transcribe the published contract. `Accepts<Actual, Brief>` fails to
 *     compile when a component stops accepting one of those props (renamed, removed, retyped).
 *  2. `ContractUsage` renders each component with every contract prop, the way a screen would.
 *
 * Adding optional props to a component keeps this file compiling; breaking a name or the
 * meaning of a prop does not.
 */
import {
  createRef,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type JSX,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  type TextareaHTMLAttributes,
} from 'react';
import { Truck, type LucideIcon } from 'lucide-react';
import { downloadCsv, toCsv } from '@/core/lib/csv';
import {
  useClickOutside,
  useDebouncedValue,
  useDisclosure,
  useDocumentTitle,
  useEscapeKey,
  useMediaQuery,
  useNow,
} from '@/core/lib/hooks';
import type { Baisa, ISODate } from '@/core/types';
import {
  Alert,
  Avatar,
  Badge,
  BilingualInput,
  BrandMark,
  Button,
  buttonClasses,
  Checkbox,
  cn,
  Combobox,
  CompanyWordmark,
  ConfirmDialog,
  DataTable,
  DateInput,
  Drawer,
  DropdownMenu,
  EmptyState,
  ExpiryBadge,
  Field,
  FullPageLoader,
  IconButton,
  Input,
  KeyValue,
  LanguageToggle,
  LinkButton,
  LiveClock,
  Modal,
  Money,
  MoneyInput,
  NumberInput,
  OverlaySectorContext,
  PageHeader,
  Panel,
  PinPad,
  ProgressBar,
  QtyStepper,
  SearchInput,
  SegmentedControl,
  Select,
  SignaturePad,
  Skeleton,
  Spinner,
  StatTile,
  StatusPipeline,
  Switch,
  Tabs,
  Textarea,
  ThemeToggle,
  ToastProvider,
  TONE_ICON,
  TONE_SOFT,
  TONE_TEXT,
  useToast,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
  type Column,
  type ComboOption,
  type DataTableProps,
  type IconButtonProps,
  type InputProps,
  type LinkButtonProps,
  type MenuItem,
  type PipelineStep,
  type SelectOption,
  type TabItem,
  type ToastApi,
  type Tone,
} from '@/core/ui';

/* ------------------------------ type helpers ------------------------------ */

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** The component still accepts everything the contract promises. */
type Accepts<Actual, Brief> = [Brief] extends [Actual] ? true : false;
/** The value is usable where the contract type is expected. */
type Satisfies<Actual, Brief> = [Actual] extends [Brief] ? true : false;
type PropsOf<C> = C extends (props: infer P) => unknown ? P : never;
type Element = JSX.Element;

/* ------------------------------- Button.tsx ------------------------------- */

export type ButtonVariantIsExact = Assert<Equal<ButtonVariant, 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'>>;
export type ButtonSizeIsExact = Assert<Equal<ButtonSize, 'sm' | 'md' | 'lg' | 'touch'>>;

interface BriefButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  iconEnd?: LucideIcon;
  flipIcon?: boolean;
  loading?: boolean;
  block?: boolean;
}
interface BriefIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  flipIcon?: boolean;
}
interface BriefLinkButtonProps {
  to: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  iconEnd?: LucideIcon;
  flipIcon?: boolean;
  block?: boolean;
  className?: string;
  children: ReactNode;
  state?: unknown;
  target?: string;
}
export type ButtonAccepts = Assert<Accepts<ButtonProps, BriefButtonProps>>;
export type ButtonForwardsRef = Assert<Accepts<ComponentProps<typeof Button>, BriefButtonProps & { ref?: Ref<HTMLButtonElement> }>>;
export type IconButtonAccepts = Assert<Accepts<IconButtonProps, BriefIconButtonProps>>;
export type IconButtonForwardsRef = Assert<
  Accepts<ComponentProps<typeof IconButton>, BriefIconButtonProps & { ref?: Ref<HTMLButtonElement> }>
>;
export type LinkButtonAccepts = Assert<Accepts<LinkButtonProps, BriefLinkButtonProps>>;
export type LinkButtonReturns = Assert<Satisfies<ReturnType<typeof LinkButton>, Element>>;
export type ButtonClassesSignature = Assert<
  Satisfies<typeof buttonClasses, (opts: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean }) => string>
>;

/* -------------------------------- Badge.tsx ------------------------------- */

export type ToneIsExact = Assert<Equal<Tone, 'neutral' | 'accent' | 'good' | 'warn' | 'bad' | 'info'>>;
export type ToneSoftShape = Assert<Satisfies<typeof TONE_SOFT, Record<Tone, string>>>;
export type ToneTextShape = Assert<Satisfies<typeof TONE_TEXT, Record<Tone, string>>>;
export type ToneIconShape = Assert<Satisfies<typeof TONE_ICON, Record<Exclude<Tone, 'neutral' | 'accent'>, LucideIcon>>>;
export type BadgeAccepts = Assert<
  Accepts<PropsOf<typeof Badge>, { tone?: Tone; icon?: LucideIcon | false; size?: 'sm' | 'md'; className?: string; children: ReactNode }>
>;
export type ExpiryBadgeAccepts = Assert<
  Accepts<
    PropsOf<typeof ExpiryBadge>,
    { date: ISODate | null | undefined; warnDays?: number; criticalDays?: number; showDate?: boolean; className?: string }
  >
>;

/* -------------------------------- Panel.tsx ------------------------------- */

export type PanelAccepts = Assert<
  Accepts<
    PropsOf<typeof Panel>,
    {
      title?: ReactNode;
      subtitle?: ReactNode;
      actions?: ReactNode;
      padding?: 'none' | 'sm' | 'md';
      className?: string;
      bodyClassName?: string;
      children?: ReactNode;
      id?: string;
    }
  >
>;
export type PageHeaderAccepts = Assert<
  Accepts<
    PropsOf<typeof PageHeader>,
    { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { to: string; label: string }; meta?: ReactNode }
  >
>;

/* ------------------------------- StatTile.tsx ----------------------------- */

export type StatTileAccepts = Assert<
  Accepts<
    PropsOf<typeof StatTile>,
    {
      label: string;
      value: ReactNode;
      hint?: ReactNode;
      icon?: LucideIcon;
      tone?: Tone;
      delta?: { pct: number; goodWhen?: 'up' | 'down'; label?: string };
      to?: string;
      onClick?: () => void;
      footer?: ReactNode;
      className?: string;
    }
  >
>;
export type ProgressBarAccepts = Assert<
  Accepts<
    PropsOf<typeof ProgressBar>,
    { value: number; max?: number; tone?: Tone; label?: string; showValue?: boolean; size?: 'sm' | 'md'; className?: string }
  >
>;

/* --------------------------------- form.tsx ------------------------------- */

type ControlSize = 'md' | 'lg' | 'touch';

export type FieldAccepts = Assert<
  Accepts<
    PropsOf<typeof Field>,
    { label: ReactNode; hint?: ReactNode; error?: ReactNode; required?: boolean; className?: string; children: ReactNode }
  >
>;
interface BriefInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  invalid?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  inputSize?: ControlSize;
}
export type InputAccepts = Assert<Accepts<InputProps, BriefInputProps>>;
export type InputForwardsRef = Assert<Accepts<ComponentProps<typeof Input>, BriefInputProps & { ref?: Ref<HTMLInputElement> }>>;
export type TextareaAccepts = Assert<
  Accepts<
    ComponentProps<typeof Textarea>,
    TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean; ref?: Ref<HTMLTextAreaElement> }
  >
>;
export type SelectOptionIsExact = Assert<Equal<SelectOption, { value: string; label: string; disabled?: boolean }>>;
export type SelectAccepts = Assert<
  Accepts<
    PropsOf<typeof Select>,
    {
      value: string;
      onChange: (value: string) => void;
      options: readonly SelectOption[];
      placeholder?: string;
      disabled?: boolean;
      invalid?: boolean;
      id?: string;
      className?: string;
      'aria-label'?: string;
      inputSize?: ControlSize;
    }
  >
>;
interface BriefToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
  className?: string;
}
export type CheckboxAccepts = Assert<Accepts<PropsOf<typeof Checkbox>, BriefToggleProps>>;
export type SwitchAccepts = Assert<Accepts<PropsOf<typeof Switch>, BriefToggleProps>>;
type Ownership = 'owned' | 'leased';
export type SegmentedControlAccepts = Assert<
  Accepts<
    PropsOf<typeof SegmentedControl<Ownership>>,
    {
      value: Ownership;
      onChange: (value: Ownership) => void;
      options: readonly { value: Ownership; label: string; icon?: LucideIcon }[];
      label: string;
      size?: 'sm' | 'md' | 'touch';
      block?: boolean;
      className?: string;
    }
  >
>;
export type NumberInputAccepts = Assert<
  Accepts<
    PropsOf<typeof NumberInput>,
    {
      value: number | null;
      onChange: (value: number | null) => void;
      min?: number;
      max?: number;
      step?: number;
      decimals?: number;
      suffix?: ReactNode;
      placeholder?: string;
      disabled?: boolean;
      invalid?: boolean;
      id?: string;
      className?: string;
      'aria-label'?: string;
      inputSize?: ControlSize;
    }
  >
>;
export type MoneyInputAccepts = Assert<
  Accepts<
    PropsOf<typeof MoneyInput>,
    {
      value: Baisa | null;
      onChange: (value: Baisa | null) => void;
      min?: Baisa;
      max?: Baisa;
      placeholder?: string;
      disabled?: boolean;
      invalid?: boolean;
      id?: string;
      className?: string;
      'aria-label'?: string;
      inputSize?: ControlSize;
      autoFocus?: boolean;
    }
  >
>;
export type DateInputAccepts = Assert<
  Accepts<
    PropsOf<typeof DateInput>,
    {
      value: ISODate | '';
      onChange: (value: ISODate | '') => void;
      min?: ISODate;
      max?: ISODate;
      disabled?: boolean;
      invalid?: boolean;
      id?: string;
      className?: string;
      'aria-label'?: string;
    }
  >
>;
export type SearchInputAccepts = Assert<
  Accepts<
    PropsOf<typeof SearchInput>,
    {
      value: string;
      onChange: (value: string) => void;
      placeholder?: string;
      className?: string;
      'aria-label'?: string;
      autoFocus?: boolean;
      inputSize?: ControlSize;
    }
  >
>;
export type BilingualInputAccepts = Assert<
  Accepts<
    PropsOf<typeof BilingualInput>,
    {
      label: string;
      value: { ar: string; en: string };
      onChange: (value: { ar: string; en: string }) => void;
      required?: boolean;
      multiline?: boolean;
      error?: ReactNode;
      hint?: ReactNode;
      className?: string;
    }
  >
>;
export type QtyStepperAccepts = Assert<
  Accepts<
    PropsOf<typeof QtyStepper>,
    {
      value: number;
      onChange: (value: number) => void;
      min?: number;
      max?: number;
      step?: number;
      size?: 'md' | 'touch';
      label: string;
      className?: string;
      disabled?: boolean;
    }
  >
>;

/* -------------------------- Money / feedback / misc ----------------------- */

export type MoneyAccepts = Assert<
  Accepts<PropsOf<typeof Money>, { value: Baisa; plain?: boolean; tone?: 'auto' | 'none'; strong?: boolean; className?: string }>
>;
export type AlertAccepts = Assert<
  Accepts<
    PropsOf<typeof Alert>,
    { tone?: Tone; title?: ReactNode; children?: ReactNode; icon?: LucideIcon; action?: ReactNode; className?: string }
  >
>;
export type EmptyStateAccepts = Assert<
  Accepts<
    PropsOf<typeof EmptyState>,
    { icon?: LucideIcon; title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }
  >
>;
export type SpinnerAccepts = Assert<Accepts<PropsOf<typeof Spinner>, { size?: 'sm' | 'md' | 'lg'; label?: string; className?: string }>>;
export type SkeletonAccepts = Assert<Accepts<PropsOf<typeof Skeleton>, { className?: string }>>;
export type FullPageLoaderTakesNoProps = Assert<Satisfies<typeof FullPageLoader, () => Element>>;
export type AvatarAccepts = Assert<Accepts<PropsOf<typeof Avatar>, { name: string; size?: 'sm' | 'md' | 'lg'; className?: string }>>;
export type KeyValueAccepts = Assert<
  Accepts<
    PropsOf<typeof KeyValue>,
    { items: readonly { label: ReactNode; value: ReactNode }[]; columns?: 1 | 2 | 3 | 4; dense?: boolean; className?: string }
  >
>;
export type LanguageToggleAccepts = Assert<Accepts<PropsOf<typeof LanguageToggle>, { variant?: 'default' | 'rail'; className?: string }>>;
export type ThemeToggleAccepts = Assert<Accepts<PropsOf<typeof ThemeToggle>, { variant?: 'default' | 'rail'; className?: string }>>;
export type LiveClockAccepts = Assert<
  Accepts<PropsOf<typeof LiveClock>, { showDate?: boolean; showSeconds?: boolean; className?: string }>
>;
export type BrandMarkAccepts = Assert<Accepts<PropsOf<typeof BrandMark>, { size?: number; className?: string }>>;
export type CompanyWordmarkAccepts = Assert<Accepts<PropsOf<typeof CompanyWordmark>, { className?: string; compact?: boolean }>>;

/* --------------------------------- Modal.tsx ------------------------------ */

export type ModalAccepts = Assert<
  Accepts<
    PropsOf<typeof Modal>,
    {
      open: boolean;
      onClose: () => void;
      title: ReactNode;
      description?: ReactNode;
      size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
      footer?: ReactNode;
      children: ReactNode;
      dismissible?: boolean;
      initialFocusRef?: RefObject<HTMLElement | null>;
      className?: string;
    }
  >
>;
export type ModalReturns = Assert<Satisfies<ReturnType<typeof Modal>, Element | null>>;
export type DrawerAccepts = Assert<
  Accepts<
    PropsOf<typeof Drawer>,
    {
      open: boolean;
      onClose: () => void;
      title: ReactNode;
      description?: ReactNode;
      footer?: ReactNode;
      children: ReactNode;
      width?: 'md' | 'lg' | 'xl';
      side?: 'end' | 'start';
    }
  >
>;
export type ConfirmDialogAccepts = Assert<
  Accepts<
    PropsOf<typeof ConfirmDialog>,
    {
      open: boolean;
      title: ReactNode;
      message?: ReactNode;
      confirmLabel?: string;
      cancelLabel?: string;
      tone?: 'default' | 'danger';
      busy?: boolean;
      onConfirm: () => void;
      onCancel: () => void;
    }
  >
>;
export type OverlaySectorContextValue = Assert<Accepts<ComponentProps<typeof OverlaySectorContext.Provider>['value'], string | null>>;

/* ---------------------------------- Tabs.tsx ------------------------------ */

type TripTab = 'active' | 'done';
export type TabItemIsExact = Assert<
  Equal<TabItem<TripTab>, { id: TripTab; label: string; icon?: LucideIcon; badge?: ReactNode; disabled?: boolean; testId?: string }>
>;
export type TabsAccepts = Assert<
  Accepts<
    PropsOf<typeof Tabs<TripTab>>,
    {
      tabs: readonly TabItem<TripTab>[];
      value: TripTab;
      onChange: (id: TripTab) => void;
      label: string;
      variant?: 'underline' | 'pills';
      size?: 'md' | 'touch';
      className?: string;
    }
  >
>;

/* -------------------------------- DataTable.tsx --------------------------- */

interface Invoice {
  id: string;
  number: string;
  customer: string;
  total: Baisa;
}
interface BriefColumn<T> {
  key: string;
  header: string;
  cell: (row: T, index: number) => ReactNode;
  sortValue?: (row: T) => string | number | null | undefined;
  align?: 'start' | 'end' | 'center';
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
  hideBelowWidth?: 640 | 768 | 896 | 1024 | 1152 | 1280;
  className?: string;
  footer?: ReactNode | ((rows: readonly T[]) => ReactNode);
}
interface BriefDataTableProps<T> {
  columns: readonly BriefColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  search?: { placeholder?: string; text: (row: T) => string };
  toolbar?: ReactNode;
  pageSize?: number;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  empty?: ReactNode;
  dense?: boolean;
  caption?: string;
  rowClassName?: (row: T) => string | undefined;
  csv?: { filename: string; headers: string[]; row: (row: T) => (string | number | null | undefined)[] };
  className?: string;
}
export type ColumnIsExact = Assert<Equal<Column<Invoice>, BriefColumn<Invoice>>>;
export type DataTableAccepts = Assert<Accepts<DataTableProps<Invoice>, BriefDataTableProps<Invoice>>>;
export type DataTableComponentAccepts = Assert<Accepts<PropsOf<typeof DataTable<Invoice>>, BriefDataTableProps<Invoice>>>;

/* --------------------------------- Toast.tsx ------------------------------ */

interface BriefToastOptions {
  description?: string;
  durationMs?: number;
}
interface BriefToastApi {
  success(message: string, opts?: BriefToastOptions): void;
  error(message: string, opts?: BriefToastOptions): void;
  info(message: string, opts?: BriefToastOptions): void;
  warn(message: string, opts?: BriefToastOptions): void;
  dismiss(id?: string): void;
}
export type ToastApiSatisfies = Assert<Satisfies<ToastApi, BriefToastApi>>;
export type UseToastSignature = Assert<Satisfies<typeof useToast, () => BriefToastApi>>;
export type ToastProviderAccepts = Assert<Accepts<PropsOf<typeof ToastProvider>, { children: ReactNode }>>;

/* ------------------------------ DropdownMenu.tsx -------------------------- */

type BriefMenuItem =
  | {
      id: string;
      label: string;
      icon?: LucideIcon;
      onSelect: () => void;
      tone?: 'default' | 'danger';
      disabled?: boolean;
      hidden?: boolean;
      hint?: string;
      flipIcon?: boolean;
      testId?: string;
    }
  | { separator: true; id?: string }
  | { header: ReactNode; id?: string };
export type MenuItemIsExact = Assert<Equal<MenuItem, BriefMenuItem>>;
export type DropdownMenuAccepts = Assert<
  Accepts<
    PropsOf<typeof DropdownMenu>,
    { trigger: ReactElement; items: readonly BriefMenuItem[]; label: string; align?: 'start' | 'end'; className?: string }
  >
>;

/* -------------------------------- Combobox.tsx ---------------------------- */

export type ComboOptionIsExact = Assert<Equal<ComboOption, { value: string; label: string; hint?: string; disabled?: boolean }>>;
export type ComboboxAccepts = Assert<
  Accepts<
    PropsOf<typeof Combobox>,
    {
      options: readonly ComboOption[];
      value: string | null;
      onChange: (value: string | null) => void;
      placeholder?: string;
      emptyText?: string;
      clearable?: boolean;
      disabled?: boolean;
      invalid?: boolean;
      id?: string;
      className?: string;
      'aria-label'?: string;
      inputSize?: ControlSize;
    }
  >
>;

/* --------------------------- Stepper / PinPad / Signature ----------------- */

export type PipelineStepIsExact = Assert<Equal<PipelineStep, { id: string; label: string; caption?: string; icon?: LucideIcon }>>;
export type StatusPipelineAccepts = Assert<
  Accepts<
    PropsOf<typeof StatusPipeline>,
    {
      steps: readonly PipelineStep[];
      current: string;
      label: string;
      size?: 'sm' | 'md';
      orientation?: 'horizontal' | 'vertical';
      tone?: Tone;
      className?: string;
    }
  >
>;
export type PinPadAccepts = Assert<
  Accepts<
    PropsOf<typeof PinPad>,
    {
      length?: number;
      onComplete: (pin: string) => void;
      error?: string | null;
      disabled?: boolean;
      busy?: boolean;
      label?: string;
      resetKey?: string | number;
      size?: 'md' | 'lg';
      className?: string;
    }
  >
>;
export type SignaturePadAccepts = Assert<
  Accepts<
    PropsOf<typeof SignaturePad>,
    {
      value?: string | null;
      onChange: (dataUrl: string | null) => void;
      height?: number;
      label?: string;
      disabled?: boolean;
      className?: string;
    }
  >
>;

/* ------------------------------ hooks and csv ----------------------------- */

type CsvRows = readonly (readonly (string | number | null | undefined)[])[];
export type UseNowSignature = Assert<Satisfies<typeof useNow, (intervalMs?: number) => number>>;
export type UseMediaQuerySignature = Assert<Satisfies<typeof useMediaQuery, (query: string) => boolean>>;
export type UseDebouncedValueSignature = Assert<Equal<ReturnType<typeof useDebouncedValue<Invoice>>, Invoice>>;
export type UseDisclosureSignature = Assert<
  Satisfies<typeof useDisclosure, (initial?: boolean) => { open: boolean; show: () => void; hide: () => void; toggle: () => void }>
>;
export type UseEscapeKeySignature = Assert<Satisfies<typeof useEscapeKey, (handler: () => void, enabled?: boolean) => void>>;
export type UseClickOutsideSignature = Assert<
  Satisfies<typeof useClickOutside, (ref: RefObject<HTMLElement | null>, handler: () => void, enabled?: boolean) => void>
>;
export type UseDocumentTitleSignature = Assert<Satisfies<typeof useDocumentTitle, (title: string) => void>>;
export type ToCsvSignature = Assert<Satisfies<typeof toCsv, (headers: readonly string[], rows: CsvRows) => string>>;
export type DownloadCsvSignature = Assert<Satisfies<typeof downloadCsv, (filename: string, headers: readonly string[], rows: CsvRows) => void>>;
export type CnSignature = Assert<Satisfies<ReturnType<typeof cn>, string>>;

/* ------------------------- every prop, used as specified ------------------ */

const invoices: readonly Invoice[] = [{ id: 'i1', number: 'FI-2026-00412', customer: 'Sur Trading Est.', total: 886250 }];

const invoiceColumns: readonly Column<Invoice>[] = [
  {
    key: 'number',
    header: 'Invoice no.',
    cell: (row, index) => <span className="num">{`${index + 1}. ${row.number}`}</span>,
    sortValue: (row) => row.number,
    className: 'w-40',
  },
  { key: 'customer', header: 'Customer', cell: (row) => row.customer, sortValue: (row) => row.customer, align: 'start', hideBelow: 'md' },
  {
    key: 'total',
    header: 'Amount (OMR)',
    cell: (row) => <Money value={row.total} plain />,
    sortValue: (row) => row.total,
    align: 'end',
    footer: <Money value={886250} plain strong />,
  },
];

const menuItems: readonly MenuItem[] = [
  { id: 'print', label: 'Print', icon: Truck, onSelect: () => {}, hint: 'P' },
  { separator: true },
  { separator: true, id: 'before-void' },
  { id: 'void', label: 'Void', onSelect: () => {}, tone: 'danger', disabled: false, hidden: false },
];

const pipeline: readonly PipelineStep[] = [
  { id: 'booked', label: 'Booked', caption: '12 Dec 2026 08:30', icon: Truck },
  { id: 'delivered', label: 'Delivered' },
];

const tripTabs: readonly TabItem<TripTab>[] = [
  { id: 'active', label: 'Active', icon: Truck, badge: 12 },
  { id: 'done', label: 'Completed', badge: <Badge size="sm">3</Badge>, disabled: true },
];

const comboOptions: readonly ComboOption[] = [
  { value: 'src-001', label: 'Sulphate-resistant cement', hint: 'SRC-001' },
  { value: 'rbr-010', label: 'Steel rebar 16 mm', disabled: true },
];

const selectOptions: readonly SelectOption[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card', disabled: true },
];

const noop = () => {};

/** Never mounted — it exists so that each contract prop is exercised by the type checker. */
export function ContractUsage(): Element {
  const now: number = useNow(1000);
  const wide: boolean = useMediaQuery('(min-width: 1024px)');
  const debounced: string = useDebouncedValue('sur', 250);
  const disclosure = useDisclosure(false);
  const panelRef = createRef<HTMLDivElement>();
  const buttonRef = createRef<HTMLButtonElement>();
  const inputRef = createRef<HTMLInputElement>();
  const textareaRef = createRef<HTMLTextAreaElement>();
  useEscapeKey(disclosure.hide, disclosure.open);
  useClickOutside(panelRef, disclosure.hide, disclosure.open);
  useDocumentTitle('Kit contract');
  const toast: ToastApi = useToast();
  const notify = () => {
    toast.success('Waybill created', { description: 'WB-2026-00042', durationMs: 4000 });
    toast.error('Not enough stock');
    toast.info('Shift opened');
    toast.warn('Insurance expires in 5 days');
    toast.dismiss();
    toast.dismiss('toast-1');
  };
  const csvText: string = toCsv(['No.', 'Amount'], [['FI-1', 12.5], [null, undefined]]);
  const exportCsv = () => downloadCsv('invoices', ['No.', 'Amount'], [['FI-1', 12.5]]);

  return (
    <OverlaySectorContext.Provider value="logistics">
      <ToastProvider>
        <div ref={panelRef} className={cn('p-4', wide && 'p-6', buttonClasses({ variant: 'outline', size: 'lg', block: true }))}>
          <PageHeader title="Trips" subtitle={debounced} actions={<Button onClick={notify}>Notify</Button>} back={{ to: '/logistics', label: 'Dashboard' }} meta={<Badge>Draft</Badge>} />
          <Panel title="Fleet" subtitle={csvText} actions={<Button onClick={exportCsv}>Export</Button>} padding="none" className="mt-4" bodyClassName="p-2" id="fleet">
            <Button ref={buttonRef} variant="primary" size="touch" icon={Truck} iconEnd={Truck} flipIcon loading={false} block type="submit" disabled={false} onClick={disclosure.show}>
              Dispatch
            </Button>
            <IconButton icon={Truck} label="Dispatch" variant="ghost" size="sm" flipIcon onClick={disclosure.toggle} />
            <LinkButton to="/logistics/trips" variant="secondary" size="md" icon={Truck} iconEnd={Truck} flipIcon block className="mt-2" state={{ from: 'kit' }} target="_blank">
              Trips
            </LinkButton>
            <Badge tone="good" icon={false} size="sm" className={TONE_TEXT.good}>
              Paid
            </Badge>
            <Badge tone="warn" icon={TONE_ICON.warn} className={TONE_SOFT.warn}>
              Overdue
            </Badge>
            <ExpiryBadge date="2026-12-31" warnDays={30} criticalDays={7} showDate className="ms-2" />
            <ExpiryBadge date={null} />
            <ExpiryBadge date={undefined} />
          </Panel>

          <StatTile label="Revenue" value={<Money value={48250750} />} hint="vs last month" icon={Truck} tone="accent" delta={{ pct: 12.4, goodWhen: 'up', label: 'vs last month' }} to="/logistics" footer={<ProgressBar value={18} max={22} tone="good" label="Trucks assigned" showValue size="sm" className="mt-1" />} className="col-span-2" />
          <StatTile label="Trips" value={now} onClick={noop} />

          <Field label="Plate" hint="As printed on the Mulkiya" error="Enter the plate number" required className="mt-2">
            <Input ref={inputRef} invalid leading={<Truck />} trailing="AB" inputSize="lg" value="4521 AB" onChange={noop} placeholder="4521 AB" />
          </Field>
          <Textarea ref={textareaRef} invalid rows={4} value="" onChange={noop} />
          <Select value="cash" onChange={(value: string) => void value} options={selectOptions} placeholder="Choose" disabled={false} invalid={false} id="payment" className="w-40" aria-label="Payment method" inputSize="touch" />
          <Checkbox checked onChange={(checked: boolean) => void checked} label="GPS installed" disabled={false} className="mt-1" />
          <Switch checked={false} onChange={(checked: boolean) => void checked} label="Available" disabled className="mt-1" />
          <SegmentedControl<Ownership> value="owned" onChange={(value: Ownership) => void value} options={[{ value: 'owned', label: 'Owned', icon: Truck }, { value: 'leased', label: 'Leased' }]} label="Ownership" size="touch" block className="mt-1" />
          <NumberInput value={48250} onChange={(value: number | null) => void value} min={0} max={999999} step={0.5} decimals={1} suffix="km" placeholder="0" disabled={false} invalid={false} id="odometer" className="w-32" aria-label="Odometer" inputSize="md" />
          <MoneyInput value={12500} onChange={(value: Baisa | null) => void value} min={0} max={1000000} placeholder="0.000" disabled={false} invalid={false} id="price" className="w-40" aria-label="Price" inputSize="lg" autoFocus={false} />
          <DateInput value="" onChange={(value: ISODate | '') => void value} min="2026-01-01" max="2026-12-31" disabled={false} invalid={false} id="due" className="w-44" aria-label="Due date" />
          <SearchInput value="" onChange={(value: string) => void value} placeholder="Search trips" className="w-72" aria-label="Search trips" autoFocus={false} inputSize="touch" />
          <BilingualInput label="Vehicle name" value={{ ar: 'شاحنة', en: 'Truck' }} onChange={(value: { ar: string; en: string }) => void value} required multiline error="Enter both names" hint="Shown on waybills" className="mt-1" />
          <QtyStepper value={2} onChange={(value: number) => void value} min={0} max={99} step={1} size="touch" label="Karak tea" className="mt-1" disabled={false} />

          <Money value={-125500} plain={false} tone="none" strong className="ms-2" />
          <Alert tone="bad" title="Payment not recorded" icon={Truck} action={<Button size="sm">Retry</Button>} className="mt-2">
            Enter OMR 240.000 or less.
          </Alert>
          <EmptyState icon={Truck} title="No waybills yet" description="Create the first waybill." action={<Button variant="primary">Create waybill</Button>} className="py-6" />
          <Spinner size="lg" label="Loading trips" className="text-accent" />
          <Skeleton className="h-4 w-40" />
          <FullPageLoader />
          <Avatar name="سالم بن حمد الحارثي" size="lg" className="ms-1" />
          <KeyValue items={[{ label: 'Customer', value: 'Sur Trading Est.' }]} columns={3} dense className="mt-2" />
          <LanguageToggle variant="rail" className="w-full" />
          <ThemeToggle variant="default" className="ms-1" />
          <LiveClock showDate showSeconds className="ms-2" />
          <BrandMark size={40} className="ms-2" />
          <CompanyWordmark className="text-rail-ink" compact />

          <Modal open={disclosure.open} onClose={disclosure.hide} title="New trip" description="Assign a truck" size="lg" footer={<Button variant="primary">Save</Button>} dismissible={false} initialFocusRef={inputRef} className="sm:max-w-3xl">
            <Field label="Plate">
              <Input />
            </Field>
          </Modal>
          <Drawer open={disclosure.open} onClose={disclosure.hide} title="Invoice" description="FI-2026-00412" footer={<Button>Close</Button>} width="xl" side="start">
            <KeyValue items={[]} columns={1} />
          </Drawer>
          <ConfirmDialog open={disclosure.open} title="Void this invoice?" message="This cannot be undone." confirmLabel="Void invoice" cancelLabel="Keep" tone="danger" busy={false} onConfirm={noop} onCancel={disclosure.hide} />

          <Tabs<TripTab> tabs={tripTabs} value="active" onChange={(id: TripTab) => void id} label="Trip views" variant="pills" size="touch" className="mt-2" />
          <DataTable<Invoice>
            columns={invoiceColumns}
            rows={invoices}
            rowKey={(row) => row.id}
            onRowClick={(row: Invoice) => void row}
            search={{ placeholder: 'Search invoices', text: (row) => `${row.number} ${row.customer}` }}
            toolbar={<Button size="sm">Filter</Button>}
            pageSize={0}
            initialSort={{ key: 'number', dir: 'desc' }}
            empty={<EmptyState title="No invoices" />}
            dense
            caption="Freight invoices"
            rowClassName={(row) => (row.total < 0 ? 'text-bad' : undefined)}
            csv={{ filename: 'freight-invoices', headers: ['No.', 'Customer', 'Amount'], row: (row) => [row.number, row.customer, row.total / 1000] }}
            className="mt-2"
          />
          <DropdownMenu trigger={<IconButton icon={Truck} label="Actions" />} items={menuItems} label="Invoice actions" align="start" className="min-w-56" />
          <Combobox options={comboOptions} value={null} onChange={(value: string | null) => void value} placeholder="Search items" emptyText="No items" clearable disabled={false} invalid={false} id="item" className="w-72" aria-label="Item" inputSize="lg" />
          <StatusPipeline steps={pipeline} current="booked" label="Trip status" size="sm" orientation="vertical" tone="good" className="mt-2" />
          <PinPad length={4} onComplete={(pin: string) => void pin} error={null} disabled={false} busy={false} label="Enter your PIN" resetKey={1} size="lg" className="mt-2" />
          <SignaturePad value={null} onChange={(dataUrl: string | null) => void dataUrl} height={160} label="Receiver signature" disabled={false} className="mt-2" />
        </div>
      </ToastProvider>
    </OverlaySectorContext.Provider>
  );
}
