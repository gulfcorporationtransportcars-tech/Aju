/**
 * Role & access matrix. The rows come from the permission lists the three
 * department data layers enforce in their store actions (`LOGISTICS_ROLES`,
 * `CAN`, `RESTAURANT_ROLES`), so the matrix always states what the system
 * actually allows; only the wording of each row is written here.
 */
import { ALL_ROLES, ROLES, type Role } from '@/core/auth';
import type { Msg, WorkspaceId } from '@/core/types';
import { CAN } from '@/sectors/construction/data';
import { LOGISTICS_ROLES } from '@/sectors/logistics/data';
import { RESTAURANT_ROLES } from '@/sectors/restaurant/data';
import { DEPARTMENTS } from '../shared/departments';

export interface AccessArea {
  key: string;
  label: Msg;
  /** Roles of the department that hold this permission. The super-admin always passes. */
  roles: readonly Role[];
}

export interface DepartmentAccess {
  workspace: WorkspaceId;
  roles: Role[];
  areas: AccessArea[];
}

type Registry = Record<string, readonly Role[]>;

const LOGISTICS_LABELS: Record<string, Msg> = {
  trips: { en: 'Book, assign, dispatch, deliver and cancel trips', ar: 'حجز الرحلات وإسنادها وإرسالها وتسليمها وإلغاؤها' },
  tripCosts: { en: 'Adjust a trip’s freight charge and costs', ar: 'تعديل أجرة الشحن وتكاليف الرحلة' },
  fleet: { en: 'Vehicles, drivers, documents, fuel logs and job cards', ar: 'المركبات والسائقون والوثائق وسجل الوقود وبطاقات الصيانة' },
  billing: { en: 'Freight invoices, payments, contracts and credit terms', ar: 'فواتير الشحن والتحصيل والعقود وشروط الائتمان' },
  clients: { en: 'Client records', ar: 'بيانات العملاء' },
  approve: { en: 'Approve dispatch overrides', ar: 'اعتماد تجاوزات الإرسال' },
};

const CONSTRUCTION_LABELS: Record<string, Msg> = {
  manageCatalog: { en: 'Add and edit items, units, barcodes and prices', ar: 'إضافة الأصناف وتعديلها مع الوحدات والباركود والأسعار' },
  adjustStock: { en: 'Stock adjustments (count corrections, damage, loss)', ar: 'تسويات المخزون (فروقات الجرد والتالف والفاقد)' },
  manageCustomers: { en: 'Add and edit customers', ar: 'إضافة العملاء وتعديل بياناتهم' },
  sell: { en: 'Quotations, sales orders, tax invoices, counter sales and customer payments', ar: 'عروض الأسعار وأوامر البيع والفواتير الضريبية ومبيعات المعرض وتحصيلات العملاء' },
  dispatch: { en: 'Delivery challans from the warehouse', ar: 'أذونات التسليم من المستودع' },
  manageSales: { en: 'Void a tax invoice and approve orders over the credit limit', ar: 'إلغاء الفواتير الضريبية واعتماد الطلبات المتجاوزة لحد الائتمان' },
  purchase: { en: 'Suppliers, price lists and purchase orders', ar: 'المورّدون وقوائم الأسعار وأوامر الشراء' },
  approvePurchase: { en: 'Approve or reject purchase orders', ar: 'اعتماد أوامر الشراء أو رفضها' },
  receiveGoods: { en: 'Receive goods against a purchase order', ar: 'استلام البضائع مقابل أمر الشراء' },
  paySuppliers: { en: 'Pay supplier bills', ar: 'سداد فواتير المورّدين' },
  manageProjects: { en: 'Create and edit projects, record project expenses', ar: 'إنشاء المشاريع وتعديلها وتسجيل مصروفاتها' },
  manageBoq: { en: 'Bill of quantities and progress', ar: 'جداول الكميات ونسب الإنجاز' },
  requisition: { en: 'Raise or cancel site material requisitions', ar: 'رفع طلبات مواد الموقع أو إلغاؤها' },
  approveRequisition: { en: 'Approve or reject requisitions', ar: 'اعتماد طلبات المواد أو رفضها' },
  issueRequisition: { en: 'Issue requisitioned materials from the warehouse', ar: 'صرف المواد المطلوبة من المستودع' },
  siteLog: { en: 'Daily site logs', ar: 'يوميات الموقع' },
  requestEquipment: { en: 'Request equipment for a site and release it', ar: 'طلب المعدات للموقع وإعادتها' },
  manageEquipment: { en: 'Equipment register, allocation and request approval', ar: 'سجل المعدات وتخصيصها واعتماد طلباتها' },
  manageSubcontracts: { en: 'Subcontractors, work orders, certificates and their payments', ar: 'مقاولو الباطن وأوامر العمل والشهادات ومدفوعاتها' },
  subcontractProgress: { en: 'Update subcontract progress', ar: 'تحديث إنجاز مقاولي الباطن' },
  proposeVariation: { en: 'Propose variations and set their completion', ar: 'اقتراح أوامر التغيير وتحديد نسبة إنجازها' },
  approveVariation: { en: 'Approve or reject variations', ar: 'اعتماد أوامر التغيير أو رفضها' },
  billing: { en: 'Progress certificates, client advance and retention release', ar: 'المستخلصات والدفعة المقدمة والإفراج عن المحتجزات' },
};

const RESTAURANT_LABELS: Record<string, Msg> = {
  orders: { en: 'Open orders, send to the kitchen, print bills, split and move tables', ar: 'فتح الطلبات وإرسالها للمطبخ وطباعة الفواتير وتقسيمها ونقل الطاولات' },
  payments: { en: 'Take payment and pay out refunds', ar: 'استلام المدفوعات وصرف المبالغ المستردة' },
  shift: { en: 'Open and close the shift, cash drops, pay-ins and pay-outs', ar: 'فتح الوردية وإغلاقها وإيداعات النقد والمقبوضات والمصروفات' },
  kitchenKds: { en: 'Work the kitchen display', ar: 'تشغيل شاشة المطبخ' },
  baristaKds: { en: 'Work the barista display', ar: 'تشغيل شاشة الباريستا' },
  serve: { en: 'Mark ready tickets as served or handed over', ar: 'تأكيد تقديم الطلبات الجاهزة أو تسليمها' },
  wastage: { en: 'Log wastage and discard expired stock', ar: 'تسجيل الهدر وإتلاف المخزون المنتهي' },
  availability: { en: 'Mark a menu item sold out or back on', ar: 'تعليم صنف بأنه نفد أو إعادته للبيع' },
  menu: { en: 'Edit the menu, modifiers and recipes', ar: 'تعديل قائمة الطعام والإضافات والوصفات' },
  inventory: { en: 'Ingredients, restock invoices, supplier payments and stock counts', ar: 'المكوّنات وفواتير التوريد ومدفوعات المورّدين والجرد' },
  compliance: { en: 'Licences, contracts and health cards', ar: 'التراخيص والعقود والبطاقات الصحية' },
  admin: { en: 'Branches, floor plans, delivery channels and overhead expenses', ar: 'الفروع ومخططات الصالة وقنوات التوصيل والمصروفات العامة' },
  approve: { en: 'Approve discounts, voids and refunds', ar: 'اعتماد الخصومات والإلغاءات والمبالغ المستردة' },
  reports: { en: 'Analytics and reports', ar: 'التحليلات والتقارير' },
};

/** What the group owner holds; there is no permission list for it because the super-admin passes every check. */
const GROUP_AREAS: readonly Msg[] = [
  { en: 'Consolidated profit and loss, VAT summary and group ledger', ar: 'الأرباح والخسائر الموحّدة وملخص الضريبة ودفتر المجموعة' },
  { en: 'User management: add, edit, deactivate, reset passwords and PINs', ar: 'إدارة المستخدمين: الإضافة والتعديل والتعطيل وإعادة تعيين كلمات المرور ورموز PIN' },
  { en: 'Audit log of every department', ar: 'سجل التدقيق لجميع الأقسام' },
  { en: 'Company profile, tax and fiscal settings', ar: 'ملف الشركة وإعدادات الضريبة والسنة المالية' },
  { en: 'Every screen and action in Logistics, Materials & Construction and Restaurants & Cafés', ar: 'كل الشاشات والإجراءات في اللوجستيات ومواد البناء والمقاولات والمطاعم والمقاهي' },
  { en: 'Approval PIN accepted in every department', ar: 'رمز الاعتماد مقبول في جميع الأقسام' },
];

/** `manageCatalog` → "Manage catalog": the fallback wording of a permission added after this file was written. */
export function humanizeKey(key: string): string {
  const words = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function areasOf(registry: Registry, labels: Record<string, Msg>): AccessArea[] {
  return Object.entries(registry).map(([key, roles]) => {
    const fallback = humanizeKey(key);
    return { key, label: labels[key] ?? { en: fallback, ar: fallback }, roles };
  });
}

const rolesOf = (workspace: WorkspaceId): Role[] =>
  ALL_ROLES.filter((role) => ROLES[role].workspace === workspace).sort((a, b) => Number(ROLES[b].manager) - Number(ROLES[a].manager));

/** One block per department: its roles (manager first) and what each may do. */
export function buildAccessMatrix(): DepartmentAccess[] {
  const areas: Record<WorkspaceId, AccessArea[]> = {
    group: GROUP_AREAS.map((label, index) => ({ key: `group-${index}`, label, roles: ['super_admin'] })),
    logistics: areasOf(LOGISTICS_ROLES, LOGISTICS_LABELS),
    construction: areasOf(CAN, CONSTRUCTION_LABELS),
    restaurant: areasOf(RESTAURANT_ROLES, RESTAURANT_LABELS),
  };
  return DEPARTMENTS.map((workspace) => ({ workspace, roles: rolesOf(workspace), areas: areas[workspace] }));
}

/** The areas of work one role holds in its own department. */
export function areasOfRole(role: Role, matrix: readonly DepartmentAccess[] = buildAccessMatrix()): AccessArea[] {
  const department = matrix.find((entry) => entry.workspace === ROLES[role].workspace);
  return department ? department.areas.filter((area) => area.roles.includes(role)) : [];
}

/** One line on what each role is for. */
export const ROLE_SUMMARY: Record<Role, Msg> = {
  super_admin: {
    en: 'Owner of the group. Works in every department, manages users and settings, reads the audit log.',
    ar: 'مالك المجموعة. يعمل في جميع الأقسام ويدير المستخدمين والإعدادات ويطّلع على سجل التدقيق.',
  },
  logistics_manager: {
    en: 'Runs the logistics department and approves dispatch overrides.',
    ar: 'يدير قسم اللوجستيات ويعتمد تجاوزات الإرسال.',
  },
  dispatcher: { en: 'Books shipments and moves trips through to delivery.', ar: 'يحجز الشحنات ويتابع الرحلات حتى التسليم.' },
  fleet_supervisor: {
    en: 'Keeps vehicles, drivers and their documents roadworthy; logs fuel and workshop jobs.',
    ar: 'يتابع جاهزية المركبات والسائقين ووثائقهم، ويسجّل الوقود وأعمال الورشة.',
  },
  logistics_accountant: {
    en: 'Issues freight invoices, records payments and follows receivables.',
    ar: 'يصدر فواتير الشحن ويسجّل التحصيلات ويتابع الذمم المدينة.',
  },
  construction_manager: {
    en: 'Runs trading and contracting; approves purchases, requisitions, variations and credit overrides.',
    ar: 'يدير التجارة والمقاولات ويعتمد المشتريات وطلبات المواد وأوامر التغيير وتجاوزات الائتمان.',
  },
  sales_officer: { en: 'Sells at the counter and to wholesale customers.', ar: 'يبيع في المعرض ولعملاء الجملة.' },
  procurement_officer: { en: 'Buys from suppliers and settles their bills.', ar: 'يشتري من المورّدين ويسدّد فواتيرهم.' },
  storekeeper: { en: 'Receives, stores, issues and counts warehouse stock.', ar: 'يستلم مخزون المستودع ويحفظه ويصرفه ويجرده.' },
  site_engineer: {
    en: 'Requests materials and equipment for the site and writes the daily log.',
    ar: 'يطلب المواد والمعدات للموقع ويكتب اليومية.',
  },
  quantity_surveyor: {
    en: 'Measures progress, prepares certificates and manages subcontracts.',
    ar: 'يقيس الإنجاز ويعدّ المستخلصات ويدير عقود الباطن.',
  },
  restaurant_manager: {
    en: 'Runs the branch; approves discounts, voids and refunds; manages menu and stock.',
    ar: 'يدير الفرع ويعتمد الخصومات والإلغاءات والمبالغ المستردة ويدير القائمة والمخزون.',
  },
  cashier: { en: 'Takes orders and payments and runs the till shift.', ar: 'يستلم الطلبات والمدفوعات ويدير وردية الصندوق.' },
  waiter: { en: 'Takes table orders and serves them.', ar: 'يأخذ طلبات الطاولات ويقدّمها.' },
  chef: { en: 'Prepares kitchen tickets and logs kitchen wastage.', ar: 'يحضّر طلبات المطبخ ويسجّل هدر المطبخ.' },
  barista: { en: 'Prepares drinks from the barista display.', ar: 'يحضّر المشروبات من شاشة الباريستا.' },
};
