/**
 * Pure helpers of the audit-log screen: indexing the trail once, filtering it,
 * the quick filters, the activity summary and the bilingual names of actions,
 * record types and metadata keys.
 */
import {
  ArrowLeftRight,
  BadgeCheck,
  Ban,
  Banknote,
  BookOpenCheck,
  Boxes,
  CircleX,
  Clock,
  DoorOpen,
  Download,
  FilePlus2,
  KeyRound,
  Pencil,
  Percent,
  Printer,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import type { AuditAction, AuditEntry } from '@/core/audit';
import { ROLES, type RoleMeta } from '@/core/auth';
import { addDays, atOmanTime, toOmanDate } from '@/core/date';
import type { ISODate, Msg } from '@/core/types';
import type { Tone } from '@/core/ui';
import { normalizeSearchText } from '@/core/ui';
import { AUDIT_DEPARTMENTS, type DepartmentId } from '../shared/departments';

/* --------------------------------- indexing -------------------------------- */

/** One entry with the values every filter needs, computed once per trail. */
export interface AuditRow {
  entry: AuditEntry;
  /** Instant in epoch milliseconds. */
  ms: number;
  /** Oman-local calendar date of the instant. */
  date: ISODate;
  /** Position in the retained chain, 0-based. */
  index: number;
}

/** Index the trail (chain order in, newest first out; ties keep the later sequence number first). */
export function indexAudit(entries: readonly AuditEntry[]): AuditRow[] {
  const rows = entries.map((entry, index) => {
    const ms = Date.parse(entry.at);
    return { entry, ms: Number.isNaN(ms) ? 0 : ms, date: toOmanDate(Number.isNaN(ms) ? 0 : ms), index };
  });
  return rows.sort((a, b) => b.ms - a.ms || b.entry.seq - a.entry.seq);
}

/** Everything the free-text search matches. */
export function auditSearchText(entry: AuditEntry): string {
  return [
    entry.seq,
    entry.actorId,
    entry.actorName_en,
    entry.actorName_ar,
    entry.entity,
    entry.entityId ?? '',
    entry.summary_en,
    entry.summary_ar,
    entry.action,
    entry.meta ? Object.values(entry.meta).join(' ') : '',
  ].join(' ');
}

/* --------------------------------- filters --------------------------------- */

export type QuickFilter = 'all' | 'signins' | 'failed' | 'approvals' | 'voids' | 'user_admin' | 'money';

export const QUICK_FILTERS: readonly QuickFilter[] = ['all', 'signins', 'failed', 'approvals', 'voids', 'user_admin', 'money'];

/** The action types behind each quick filter. */
export const QUICK_ACTIONS: Record<Exclude<QuickFilter, 'all'>, readonly AuditAction[]> = {
  signins: ['login'],
  failed: ['login_failed'],
  approvals: ['approve', 'reject'],
  voids: ['void', 'discount'],
  user_admin: ['user_admin'],
  money: ['post', 'payment'],
};

export const AUDIT_ACTIONS: readonly AuditAction[] = [
  'login',
  'login_failed',
  'logout',
  'switch_workspace',
  'create',
  'update',
  'delete',
  'approve',
  'reject',
  'post',
  'payment',
  'status',
  'void',
  'discount',
  'stock',
  'shift',
  'print',
  'export',
  'settings',
  'user_admin',
  'reset',
];

export const isQuickFilter = (value: string | null | undefined): value is QuickFilter =>
  value !== null && value !== undefined && (QUICK_FILTERS as readonly string[]).includes(value);
export const isAuditAction = (value: string | null | undefined): value is AuditAction =>
  value !== null && value !== undefined && (AUDIT_ACTIONS as readonly string[]).includes(value);

export interface AuditFilters {
  quick: QuickFilter;
  department: DepartmentId | '';
  action: AuditAction | '';
  /** Actor id: an Employee ID, `anonymous` or `system`. */
  actor: string;
  from: ISODate | '';
  to: ISODate | '';
  q: string;
}

export const NO_AUDIT_FILTERS: AuditFilters = { quick: 'all', department: '', action: '', actor: '', from: '', to: '', q: '' };

export function activeAuditFilterCount(filters: AuditFilters): number {
  return (
    Number(filters.quick !== 'all') +
    Number(filters.department !== '') +
    Number(filters.action !== '') +
    Number(filters.actor !== '') +
    Number(filters.from !== '' || filters.to !== '') +
    Number(filters.q.trim() !== '')
  );
}

/**
 * Apply every filter except (optionally) the quick filter, so the quick-filter
 * chips can show how many entries each would leave.
 */
export function filterAudit(
  rows: readonly AuditRow[],
  filters: AuditFilters,
  options: { ignoreQuick?: boolean; searchText?: (row: AuditRow) => string } = {},
): AuditRow[] {
  const quickActions = !options.ignoreQuick && filters.quick !== 'all' ? QUICK_ACTIONS[filters.quick] : null;
  const fromMs = filters.from ? Date.parse(atOmanTime(filters.from, 0)) : null;
  // The "to" day is included in full.
  const toMs = filters.to ? Date.parse(atOmanTime(addDays(filters.to, 1), 0)) : null;
  const actor = filters.actor.trim().toLowerCase();
  const terms = normalizeSearchText(filters.q).split(' ').filter(Boolean);
  const text = options.searchText ?? ((row: AuditRow) => normalizeSearchText(auditSearchText(row.entry)));

  return rows.filter((row) => {
    const { entry } = row;
    if (quickActions && !quickActions.includes(entry.action)) return false;
    if (filters.department && entry.workspace !== filters.department) return false;
    if (filters.action && entry.action !== filters.action) return false;
    if (actor && entry.actorId.toLowerCase() !== actor) return false;
    if (fromMs !== null && row.ms < fromMs) return false;
    if (toMs !== null && row.ms >= toMs) return false;
    if (terms.length > 0) {
      const haystack = text(row);
      if (!terms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });
}

/** How many of `rows` each quick filter keeps. */
export function quickFilterCounts(rows: readonly AuditRow[]): Record<QuickFilter, number> {
  const counts: Record<QuickFilter, number> = { all: rows.length, signins: 0, failed: 0, approvals: 0, voids: 0, user_admin: 0, money: 0 };
  for (const { entry } of rows) {
    for (const quick of QUICK_FILTERS) {
      if (quick !== 'all' && QUICK_ACTIONS[quick].includes(entry.action)) counts[quick] += 1;
    }
  }
  return counts;
}

/** Failed sign-in attempts at or after `sinceMs` — the sidebar badge. */
export function failedSignInsSince(entries: readonly AuditEntry[], sinceMs: number): number {
  let count = 0;
  for (const entry of entries) {
    if (entry.action === 'login_failed' && Date.parse(entry.at) >= sinceMs) count += 1;
  }
  return count;
}

/* ----------------------------- activity summary ---------------------------- */

export interface DayActivity {
  date: ISODate;
  /** Entries per department on that day. */
  counts: Record<DepartmentId, number>;
  total: number;
}

const emptyCounts = (): Record<DepartmentId, number> => ({ group: 0, logistics: 0, construction: 0, restaurant: 0, system: 0 });

/** Entries per day and department for the `days` days ending on `today` (oldest day first). */
export function activityByDay(rows: readonly AuditRow[], today: ISODate, days = 14): DayActivity[] {
  const result: DayActivity[] = [];
  const byDate = new Map<ISODate, DayActivity>();
  for (let offset = days - 1; offset >= 0; offset--) {
    const day: DayActivity = { date: addDays(today, -offset), counts: emptyCounts(), total: 0 };
    result.push(day);
    byDate.set(day.date, day);
  }
  for (const row of rows) {
    const day = byDate.get(row.date);
    if (!day) continue;
    const department = (AUDIT_DEPARTMENTS as readonly string[]).includes(row.entry.workspace) ? row.entry.workspace : 'system';
    day.counts[department] += 1;
    day.total += 1;
  }
  return result;
}

export interface ActorActivity {
  actorId: string;
  name_en: string;
  name_ar: string;
  role: string;
  count: number;
  /** Instant of the actor's latest entry in the window. */
  lastMs: number;
}

/** The signed-in users with the most entries on or after `since` (unauthenticated and system entries excluded). */
export function mostActiveUsers(rows: readonly AuditRow[], since: ISODate, limit = 5): ActorActivity[] {
  const byActor = new Map<string, ActorActivity>();
  for (const row of rows) {
    const { entry } = row;
    if (row.date < since || entry.actorId === 'anonymous' || entry.actorId === 'system') continue;
    const current = byActor.get(entry.actorId);
    if (current) {
      current.count += 1;
      if (row.ms > current.lastMs) current.lastMs = row.ms;
    } else {
      byActor.set(entry.actorId, {
        actorId: entry.actorId,
        name_en: entry.actorName_en,
        name_ar: entry.actorName_ar,
        role: entry.actorRole,
        count: 1,
        lastMs: row.ms,
      });
    }
  }
  return [...byActor.values()].sort((a, b) => b.count - a.count || b.lastMs - a.lastMs || a.actorId.localeCompare(b.actorId)).slice(0, limit);
}

/** Everyone who appears as an actor in the trail, for the actor filter (first appearance wins the name). */
export function distinctActors(rows: readonly AuditRow[]): { actorId: string; name_en: string; name_ar: string }[] {
  const seen = new Map<string, { actorId: string; name_en: string; name_ar: string }>();
  for (const { entry } of rows) {
    if (!seen.has(entry.actorId)) seen.set(entry.actorId, { actorId: entry.actorId, name_en: entry.actorName_en, name_ar: entry.actorName_ar });
  }
  return [...seen.values()];
}

/* ---------------------------------- labels --------------------------------- */

export interface ActionMeta {
  label: Msg;
  icon: LucideIcon;
  tone: Tone;
}

export const ACTION_META: Record<AuditAction, ActionMeta> = {
  login: { label: { en: 'Sign-in', ar: 'تسجيل دخول' }, icon: KeyRound, tone: 'neutral' },
  login_failed: { label: { en: 'Failed sign-in', ar: 'دخول فاشل' }, icon: ShieldAlert, tone: 'bad' },
  logout: { label: { en: 'Sign-out', ar: 'تسجيل خروج' }, icon: DoorOpen, tone: 'neutral' },
  switch_workspace: { label: { en: 'Workspace switch', ar: 'تبديل القسم' }, icon: ArrowLeftRight, tone: 'neutral' },
  create: { label: { en: 'Created', ar: 'إنشاء' }, icon: FilePlus2, tone: 'accent' },
  update: { label: { en: 'Updated', ar: 'تعديل' }, icon: Pencil, tone: 'neutral' },
  delete: { label: { en: 'Deleted', ar: 'حذف' }, icon: Trash2, tone: 'warn' },
  approve: { label: { en: 'Approved', ar: 'اعتماد' }, icon: BadgeCheck, tone: 'good' },
  reject: { label: { en: 'Rejected', ar: 'رفض' }, icon: CircleX, tone: 'bad' },
  post: { label: { en: 'Posting', ar: 'ترحيل مالي' }, icon: BookOpenCheck, tone: 'info' },
  payment: { label: { en: 'Payment', ar: 'دفعة' }, icon: Banknote, tone: 'info' },
  status: { label: { en: 'Status change', ar: 'تغيير حالة' }, icon: RefreshCw, tone: 'neutral' },
  void: { label: { en: 'Void', ar: 'إلغاء' }, icon: Ban, tone: 'warn' },
  discount: { label: { en: 'Discount', ar: 'خصم' }, icon: Percent, tone: 'warn' },
  stock: { label: { en: 'Stock movement', ar: 'حركة مخزون' }, icon: Boxes, tone: 'neutral' },
  shift: { label: { en: 'Shift', ar: 'وردية' }, icon: Clock, tone: 'neutral' },
  print: { label: { en: 'Print', ar: 'طباعة' }, icon: Printer, tone: 'neutral' },
  export: { label: { en: 'Export', ar: 'تصدير' }, icon: Download, tone: 'neutral' },
  settings: { label: { en: 'Settings change', ar: 'تغيير إعدادات' }, icon: Settings, tone: 'accent' },
  user_admin: { label: { en: 'User administration', ar: 'إدارة المستخدمين' }, icon: UserCog, tone: 'accent' },
  reset: { label: { en: 'Data reset', ar: 'إعادة ضبط البيانات' }, icon: RotateCcw, tone: 'warn' },
};

const UNKNOWN_ACTION: ActionMeta = { label: { en: 'Other', ar: 'أخرى' }, icon: Pencil, tone: 'neutral' };

/** Display data of an action; an action this screen does not know yet reads as its own name. */
export function actionMeta(action: string): ActionMeta {
  const known = (ACTION_META as Record<string, ActionMeta | undefined>)[action];
  if (known) return known;
  const name = humanize(action);
  return { ...UNKNOWN_ACTION, label: { en: name, ar: name } };
}

/** `purchase_order` → "Purchase order". */
export function humanize(key: string): string {
  const words = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const ENTITY_LABELS: Record<string, Msg> = {
  // shared
  session: { en: 'Session', ar: 'جلسة دخول' },
  user: { en: 'User', ar: 'مستخدم' },
  vat_settings: { en: 'Tax settings', ar: 'إعدادات الضريبة' },
  settings: { en: 'Settings', ar: 'الإعدادات' },
  expense: { en: 'Expense', ar: 'مصروف' },
  invoice: { en: 'Invoice', ar: 'فاتورة' },
  // logistics
  trip: { en: 'Trip', ar: 'رحلة' },
  waybill: { en: 'Waybill', ar: 'بوليصة شحن' },
  vehicle: { en: 'Vehicle', ar: 'مركبة' },
  vehicle_document: { en: 'Vehicle document', ar: 'وثيقة مركبة' },
  driver: { en: 'Driver', ar: 'سائق' },
  driver_document: { en: 'Driver document', ar: 'وثيقة سائق' },
  fuel_log: { en: 'Fuel log', ar: 'سجل وقود' },
  maintenance_job: { en: 'Workshop job', ar: 'أمر صيانة' },
  contract: { en: 'Contract', ar: 'عقد' },
  client: { en: 'Client', ar: 'عميل' },
  // building materials & construction
  sku: { en: 'Stock item', ar: 'صنف' },
  stock_adjustment: { en: 'Stock adjustment', ar: 'تسوية مخزون' },
  customer: { en: 'Customer', ar: 'عميل' },
  quotation: { en: 'Quotation', ar: 'عرض سعر' },
  sales_order: { en: 'Sales order', ar: 'أمر بيع' },
  sales_invoice: { en: 'Tax invoice', ar: 'فاتورة ضريبية' },
  counter_sale: { en: 'Counter sale', ar: 'بيع معرض' },
  delivery_challan: { en: 'Delivery challan', ar: 'إذن تسليم' },
  supplier: { en: 'Supplier', ar: 'مورّد' },
  supplier_price: { en: 'Supplier price', ar: 'سعر مورّد' },
  supplier_bill: { en: 'Supplier bill', ar: 'فاتورة مورّد' },
  purchase_order: { en: 'Purchase order', ar: 'أمر شراء' },
  grn: { en: 'Goods receipt', ar: 'إذن استلام' },
  project: { en: 'Project', ar: 'مشروع' },
  project_expense: { en: 'Project expense', ar: 'مصروف مشروع' },
  project_advance: { en: 'Client advance', ar: 'دفعة مقدمة' },
  boq_item: { en: 'BOQ item', ar: 'بند كميات' },
  requisition: { en: 'Material requisition', ar: 'طلب مواد' },
  site_log: { en: 'Site log', ar: 'يومية موقع' },
  equipment: { en: 'Equipment', ar: 'معدة' },
  equipment_request: { en: 'Equipment request', ar: 'طلب معدة' },
  equipment_allocation: { en: 'Equipment allocation', ar: 'تخصيص معدة' },
  subcontractor: { en: 'Subcontractor', ar: 'مقاول باطن' },
  subcontract: { en: 'Subcontract', ar: 'عقد باطن' },
  subcontract_order: { en: 'Subcontract order', ar: 'أمر عمل باطن' },
  subcontract_certificate: { en: 'Subcontract certificate', ar: 'شهادة مقاول باطن' },
  variation: { en: 'Variation', ar: 'أمر تغيير' },
  ipc: { en: 'Progress certificate', ar: 'مستخلص' },
  retention_release: { en: 'Retention release', ar: 'إفراج عن محتجزات' },
  // restaurants & cafés
  pos_order: { en: 'POS order', ar: 'طلب نقطة البيع' },
  pos_receipt: { en: 'Receipt', ar: 'إيصال' },
  pos_shift: { en: 'Till shift', ar: 'وردية صندوق' },
  menu_item: { en: 'Menu item', ar: 'صنف قائمة' },
  menu_category: { en: 'Menu category', ar: 'فئة قائمة' },
  modifier_group: { en: 'Modifier group', ar: 'مجموعة إضافات' },
  recipe: { en: 'Recipe', ar: 'وصفة' },
  ingredient: { en: 'Ingredient', ar: 'مكوّن' },
  restock_invoice: { en: 'Restock invoice', ar: 'فاتورة توريد' },
  wastage: { en: 'Wastage', ar: 'هدر' },
  stock_count: { en: 'Stock count', ar: 'جرد' },
  compliance_doc: { en: 'Compliance document', ar: 'وثيقة امتثال' },
  delivery_channel: { en: 'Delivery channel', ar: 'قناة توصيل' },
  branch: { en: 'Branch', ar: 'فرع' },
  table: { en: 'Table', ar: 'طاولة' },
};

/** Name of a record type; one this screen does not know yet reads as its own key. */
export function entityLabel(entity: string): Msg {
  const known = ENTITY_LABELS[entity];
  if (known) return known;
  const name = humanize(entity);
  return { en: name, ar: name };
}

const ACTOR_ROLE_LABELS: Record<string, Msg> = {
  anonymous: { en: 'Not signed in', ar: 'غير مسجّل الدخول' },
  system: { en: 'System', ar: 'النظام' },
};

/** Role of an actor as recorded on the entry (a role key, `anonymous` or `system`). */
export function actorRoleLabel(role: string): Msg {
  const known = (ROLES as Record<string, RoleMeta | undefined>)[role];
  if (known) return known.label;
  return ACTOR_ROLE_LABELS[role] ?? { en: humanize(role), ar: humanize(role) };
}

const META_LABELS: Record<string, Msg> = {
  amount: { en: 'Amount', ar: 'المبلغ' },
  total: { en: 'Total', ar: 'الإجمالي' },
  subtotal: { en: 'Subtotal', ar: 'المجموع الفرعي' },
  net: { en: 'Net amount', ar: 'الصافي' },
  vat: { en: 'VAT', ar: 'ضريبة القيمة المضافة' },
  paid: { en: 'Paid', ar: 'المدفوع' },
  cost: { en: 'Cost', ar: 'التكلفة' },
  value: { en: 'Value', ar: 'القيمة' },
  price: { en: 'Price', ar: 'السعر' },
  previousPrice: { en: 'Previous price', ar: 'السعر السابق' },
  balance: { en: 'Balance', ar: 'الرصيد' },
  retention: { en: 'Retention', ar: 'المحتجز' },
  thisGross: { en: 'Gross this certificate', ar: 'إجمالي هذا المستخلص' },
  advanceRecovery: { en: 'Advance recovery', ar: 'استرداد الدفعة المقدمة' },
  totalReceivable: { en: 'Receivable', ar: 'المستحق' },
  revisedContract: { en: 'Revised contract value', ar: 'قيمة العقد المعدّلة' },
  creditLimit: { en: 'Credit limit', ar: 'حد الائتمان' },
  exceededBy: { en: 'Over the limit by', ar: 'مقدار تجاوز الحد' },
  creditOverride: { en: 'Credit override', ar: 'تجاوز ائتماني' },
  openingFloat: { en: 'Opening float', ar: 'رصيد افتتاح الصندوق' },
  counted: { en: 'Counted', ar: 'المعدود' },
  expected: { en: 'Expected', ar: 'المتوقع' },
  variance: { en: 'Variance', ar: 'الفرق' },
  cash: { en: 'Cash', ar: 'نقداً' },
  receipts: { en: 'Receipts', ar: 'عدد الإيصالات' },
  refunded: { en: 'Refunded', ar: 'المبلغ المسترد' },
  restocked: { en: 'Returned to stock', ar: 'أعيد للمخزون' },
  stockReturned: { en: 'Stock returned', ar: 'إرجاع المخزون' },
  method: { en: 'Payment method', ar: 'طريقة الدفع' },
  approvedBy: { en: 'Approved by', ar: 'اعتمده' },
  reason: { en: 'Reason', ar: 'السبب' },
  kind: { en: 'Kind', ar: 'النوع' },
  from: { en: 'From', ar: 'من' },
  to: { en: 'To', ar: 'إلى' },
  project: { en: 'Project', ar: 'المشروع' },
  sku: { en: 'Stock item', ar: 'الصنف' },
  qty: { en: 'Quantity', ar: 'الكمية' },
  litres: { en: 'Litres', ar: 'اللترات' },
  override: { en: 'Override', ar: 'تجاوز' },
  issues: { en: 'Issues overridden', ar: 'الملاحظات المتجاوزة' },
  available: { en: 'Available', ar: 'متاح للبيع' },
  lineStatus: { en: 'Line status', ar: 'حالة البند' },
  role: { en: 'Role', ar: 'الدور' },
  vatEnabled: { en: 'VAT enabled', ar: 'الضريبة مفعّلة' },
  vatRatePct: { en: 'VAT rate (%)', ar: 'نسبة الضريبة (%)' },
  menuPricesIncludeVat: { en: 'Menu prices include VAT', ar: 'أسعار القائمة تشمل الضريبة' },
  previousVatEnabled: { en: 'VAT enabled before', ar: 'الضريبة مفعّلة سابقاً' },
  previousVatRatePct: { en: 'VAT rate before (%)', ar: 'نسبة الضريبة السابقة (%)' },
  previousMenuPricesIncludeVat: { en: 'Menu prices included VAT before', ar: 'أسعار القائمة كانت تشمل الضريبة' },
};

/** Label of a metadata key, or `null` when only the raw key is known. */
export function metaLabel(key: string): Msg | null {
  return META_LABELS[key] ?? null;
}

/**
 * Metadata keys that always hold an amount in baisa. Only keys with one meaning
 * in every department are listed; the raw value is always shown as recorded,
 * the amount in rials is a reading aid beside it.
 */
const MONEY_META_KEYS = new Set([
  'amount',
  'total',
  'subtotal',
  'net',
  'vat',
  'cost',
  'price',
  'previousPrice',
  'balance',
  'retention',
  'thisGross',
  'advanceRecovery',
  'totalReceivable',
  'revisedContract',
  'creditLimit',
  'exceededBy',
  'openingFloat',
]);

export function isMoneyMeta(key: string, value: unknown): value is number {
  return MONEY_META_KEYS.has(key) && typeof value === 'number' && Number.isInteger(value);
}

/* ---------------------------------- hashes --------------------------------- */

/** `36d01d68…e227a01a` — enough of a SHA-256 hash to compare by eye. */
export function shortHash(hash: string, lead = 8, tail = 8): string {
  return hash.length <= lead + tail + 1 ? hash : `${hash.slice(0, lead)}…${hash.slice(-tail)}`;
}
