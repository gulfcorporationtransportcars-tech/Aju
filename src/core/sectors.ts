/**
 * Workspace registry: the three operating sectors plus the group executive
 * portal. Drives the landing page cards, login screens, routing and theming.
 */
import { Landmark, Truck, HardHat, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import type { Msg, SectorId, WorkspaceId } from './types';

export interface WorkspaceMeta {
  id: WorkspaceId;
  /** URL segment: `/login/<slug>` and `/<slug>/…`. */
  slug: string;
  basePath: string;
  loginPath: string;
  /** Registered activity sector codes shown on the landing card. */
  codes: string[];
  name: Msg;
  shortName: Msg;
  subtitle: Msg;
  /** Short lines describing what the department runs (landing card). */
  operations: Msg[];
  icon: LucideIcon;
  /** Fast PIN-pad sign-in is offered on this department's login screen. */
  pinLogin: boolean;
}

export const WORKSPACES: Record<WorkspaceId, WorkspaceMeta> = {
  logistics: {
    id: 'logistics',
    slug: 'logistics',
    basePath: '/logistics',
    loginPath: '/login/logistics',
    codes: ['S13'],
    name: { en: 'Logistics Services', ar: 'الخدمات اللوجستية' },
    shortName: { en: 'Logistics', ar: 'اللوجستيات' },
    subtitle: {
      en: 'Fleet, dispatch and freight across Oman corridors',
      ar: 'الأسطول والتوزيع والشحن عبر ممرات السلطنة',
    },
    operations: [
      { en: 'Trips, dispatch and bilingual waybills', ar: 'الرحلات والتوزيع وبوالص الشحن' },
      { en: 'Fleet, drivers and document expiry', ar: 'الأسطول والسائقون وانتهاء الوثائق' },
      { en: 'Freight invoicing and trip profitability', ar: 'فوترة الشحن وربحية الرحلات' },
    ],
    icon: Truck,
    pinLogin: false,
  },
  construction: {
    id: 'construction',
    slug: 'construction',
    basePath: '/construction',
    loginPath: '/login/construction',
    codes: ['S42', 'S63'],
    name: { en: 'Building Materials & Construction', ar: 'تجارة مواد البناء ومقاولات التشييد' },
    shortName: { en: 'Materials & Construction', ar: 'مواد البناء والمقاولات' },
    subtitle: {
      en: 'Trading warehouse linked to live construction sites',
      ar: 'مستودع تجاري مرتبط بمواقع التشييد',
    },
    operations: [
      { en: 'Warehouse stock, quotations and tax invoices', ar: 'مخزون المستودع وعروض الأسعار والفواتير الضريبية' },
      { en: 'Projects, BOQ and site requisitions', ar: 'المشاريع وجداول الكميات وطلبات المواقع' },
      { en: 'Progress billing and retention ledger', ar: 'المستخلصات ودفتر المحتجزات' },
    ],
    icon: HardHat,
    pinLogin: false,
  },
  restaurant: {
    id: 'restaurant',
    slug: 'restaurants-cafe',
    basePath: '/restaurants-cafe',
    loginPath: '/login/restaurants-cafe',
    codes: ['S28'],
    name: { en: 'Restaurants & Cafés', ar: 'المطاعم والمقاهي' },
    shortName: { en: 'Restaurants & Cafés', ar: 'المطاعم والمقاهي' },
    subtitle: {
      en: 'Point of sale, kitchen display and recipe costing',
      ar: 'نقطة البيع وشاشة المطبخ وتكلفة الوصفات',
    },
    operations: [
      { en: 'Touch POS with dine-in, takeaway and delivery', ar: 'نقطة بيع لمسية للصالة والسفري والتوصيل' },
      { en: 'Kitchen and barista display tickets', ar: 'تذاكر شاشة المطبخ والباريستا' },
      { en: 'Recipes, stock, wastage and compliance', ar: 'الوصفات والمخزون والهدر والامتثال' },
    ],
    icon: UtensilsCrossed,
    pinLogin: true,
  },
  group: {
    id: 'group',
    slug: 'group',
    basePath: '/group',
    loginPath: '/login/group',
    codes: [],
    name: { en: 'Group Executive Portal', ar: 'بوابة الإدارة التنفيذية للمجموعة' },
    shortName: { en: 'Group Consolidated View', ar: 'العرض الموحّد للمجموعة' },
    subtitle: {
      en: 'Consolidated profit and loss, users and audit trail',
      ar: 'الأرباح والخسائر الموحّدة والمستخدمون وسجل التدقيق',
    },
    operations: [],
    icon: Landmark,
    pinLogin: false,
  },
};

/** The three sector cards on the landing page, in display order. */
export const SECTOR_IDS: readonly SectorId[] = ['logistics', 'construction', 'restaurant'];
export const WORKSPACE_IDS: readonly WorkspaceId[] = ['logistics', 'construction', 'restaurant', 'group'];

export function workspaceFromSlug(slug: string | undefined): WorkspaceMeta | undefined {
  if (!slug) return undefined;
  const wanted = slug.trim().toLowerCase();
  return WORKSPACE_IDS.map((id) => WORKSPACES[id]).find((w) => w.slug === wanted);
}

export function isSector(id: WorkspaceId): id is SectorId {
  return id !== 'group';
}
