/** Roles and the department each role belongs to (RBAC matrix). */
import type { Msg, WorkspaceId } from '../types';

export type Role =
  // group
  | 'super_admin'
  // logistics (S13)
  | 'logistics_manager'
  | 'dispatcher'
  | 'fleet_supervisor'
  | 'logistics_accountant'
  // building materials & construction (S42 & S63)
  | 'construction_manager'
  | 'sales_officer'
  | 'procurement_officer'
  | 'storekeeper'
  | 'site_engineer'
  | 'quantity_surveyor'
  // restaurants & cafés (S28)
  | 'restaurant_manager'
  | 'cashier'
  | 'waiter'
  | 'chef'
  | 'barista';

export interface RoleMeta {
  workspace: WorkspaceId;
  label: Msg;
  /** Holds approval authority in the department (approvals, voids, discounts). */
  manager: boolean;
}

export const ROLES: Record<Role, RoleMeta> = {
  super_admin: { workspace: 'group', label: { en: 'Group Owner / Super-Admin', ar: 'مالك المجموعة / المدير العام' }, manager: true },

  logistics_manager: { workspace: 'logistics', label: { en: 'Logistics Manager', ar: 'مدير اللوجستيات' }, manager: true },
  dispatcher: { workspace: 'logistics', label: { en: 'Dispatcher', ar: 'منسّق الرحلات' }, manager: false },
  fleet_supervisor: { workspace: 'logistics', label: { en: 'Fleet & Workshop Supervisor', ar: 'مشرف الأسطول والورشة' }, manager: false },
  logistics_accountant: { workspace: 'logistics', label: { en: 'Freight Accountant', ar: 'محاسب الشحن' }, manager: false },

  construction_manager: { workspace: 'construction', label: { en: 'Division Manager', ar: 'مدير القطاع' }, manager: true },
  sales_officer: { workspace: 'construction', label: { en: 'Counter & Wholesale Sales', ar: 'مبيعات المعرض والجملة' }, manager: false },
  procurement_officer: { workspace: 'construction', label: { en: 'Procurement Officer', ar: 'مسؤول المشتريات' }, manager: false },
  storekeeper: { workspace: 'construction', label: { en: 'Storekeeper', ar: 'أمين المستودع' }, manager: false },
  site_engineer: { workspace: 'construction', label: { en: 'Site Engineer', ar: 'مهندس الموقع' }, manager: false },
  quantity_surveyor: { workspace: 'construction', label: { en: 'Quantity Surveyor', ar: 'مهندس الكميات' }, manager: false },

  restaurant_manager: { workspace: 'restaurant', label: { en: 'Branch Manager', ar: 'مدير الفرع' }, manager: true },
  cashier: { workspace: 'restaurant', label: { en: 'Cashier', ar: 'أمين الصندوق' }, manager: false },
  waiter: { workspace: 'restaurant', label: { en: 'Waiter', ar: 'نادل' }, manager: false },
  chef: { workspace: 'restaurant', label: { en: 'Chef', ar: 'طاهٍ' }, manager: false },
  barista: { workspace: 'restaurant', label: { en: 'Barista', ar: 'باريستا' }, manager: false },
};

export const ALL_ROLES = Object.keys(ROLES) as Role[];

export function rolesOfWorkspace(workspace: WorkspaceId): Role[] {
  return ALL_ROLES.filter((role) => ROLES[role].workspace === workspace);
}

/** The single role that manages a department. */
export function managerRoleOf(workspace: WorkspaceId): Role {
  return ALL_ROLES.find((role) => ROLES[role].workspace === workspace && ROLES[role].manager) ?? 'super_admin';
}
