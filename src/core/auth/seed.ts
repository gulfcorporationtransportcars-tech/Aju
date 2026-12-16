/**
 * Pre-seeded demo accounts. These credentials are shown on each department's
 * login screen while `DEMO_MODE` is on.
 *
 * Where the demo is on:
 *  - device mode (the dev server, tests, a single browser): unless the build sets `VITE_DEMO_MODE=false`;
 *  - server mode: only on the demo server (`node server.cjs --demo`, Start-Demo.bat), which creates these accounts
 *    itself (`server/lib/demo.cjs`). A production office server starts empty: no sample data, no demo sign-ins;
 *    the owner sets up the company and the accounts on the first-run screen.
 */
import { HQ_BRANCH_ID, MUSCAT_BRANCH_ID } from '../company';
import { isDemoServer, isServerMode } from '../server/mode';
import type { Role } from './roles';

export const DEMO_MODE: boolean = isServerMode() ? isDemoServer() : import.meta.env?.VITE_DEMO_MODE !== 'false';

export interface DemoAccount {
  employeeId: string;
  email: string;
  name_ar: string;
  name_en: string;
  role: Role;
  password: string;
  /** 4-digit PIN: fast sign-in for restaurant staff, approval PIN for managers. */
  pin?: string;
  /** When the account was opened, as days before today (demo history). */
  joinedDaysAgo: number;
  /** Last sign-in before today's session, as days before today and Oman time (demo history). */
  lastSeen: { daysAgo: number; at: string };
  branchId: string;
  phone?: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    employeeId: 'DH-0001',
    email: 'owner@darwas.om',
    name_ar: 'سالم بن حمد الغيلاني',
    name_en: 'Salim bin Hamad Al Ghailani',
    role: 'super_admin',
    password: 'Darwas@2026',
    pin: '9999',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 700,
    lastSeen: { daysAgo: 1, at: '21:40' },
  },

  // Logistics — Sur head office
  {
    employeeId: 'LG-1001',
    email: 'logistics.manager@darwas.om',
    name_ar: 'خالد بن سعيد المخيني',
    name_en: 'Khalid bin Said Al Mukhaini',
    role: 'logistics_manager',
    password: 'Logistics@2026',
    pin: '1313',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 610,
    lastSeen: { daysAgo: 0, at: '07:05' },
  },
  {
    employeeId: 'LG-1002',
    email: 'dispatch@darwas.om',
    name_ar: 'ناصر بن علي العلوي',
    name_en: 'Nasser bin Ali Al Alawi',
    role: 'dispatcher',
    password: 'Dispatch@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 540,
    lastSeen: { daysAgo: 0, at: '06:20' },
  },
  {
    employeeId: 'LG-1003',
    email: 'fleet@darwas.om',
    name_ar: 'راشد بن محمد الحارثي',
    name_en: 'Rashid bin Mohammed Al Harthi',
    role: 'fleet_supervisor',
    password: 'Fleet@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 480,
    lastSeen: { daysAgo: 1, at: '17:30' },
  },
  {
    employeeId: 'LG-1004',
    email: 'freight.accounts@darwas.om',
    name_ar: 'مريم بنت عبدالله السنانية',
    name_en: 'Maryam bint Abdullah Al Sinani',
    role: 'logistics_accountant',
    password: 'Accounts@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 395,
    lastSeen: { daysAgo: 1, at: '08:10' },
  },

  // Building materials & construction — Sur head office
  {
    employeeId: 'CN-2001',
    email: 'construction.manager@darwas.om',
    name_ar: 'م. أحمد بن سالم الفارسي',
    name_en: 'Eng. Ahmed bin Salim Al Farsi',
    role: 'construction_manager',
    password: 'Build@2026',
    pin: '4263',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 650,
    lastSeen: { daysAgo: 1, at: '16:45' },
  },
  {
    employeeId: 'CN-2002',
    email: 'sales@darwas.om',
    name_ar: 'يوسف بن خميس البلوشي',
    name_en: 'Yousuf bin Khamis Al Balushi',
    role: 'sales_officer',
    password: 'Sales@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 300,
    lastSeen: { daysAgo: 1, at: '19:55' },
  },
  {
    employeeId: 'CN-2003',
    email: 'procurement@darwas.om',
    name_ar: 'هلال بن سيف الراشدي',
    name_en: 'Hilal bin Saif Al Rashdi',
    role: 'procurement_officer',
    password: 'Procure@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 270,
    lastSeen: { daysAgo: 1, at: '14:20' },
  },
  {
    employeeId: 'CN-2004',
    email: 'store@darwas.om',
    name_ar: 'سعيد بن جمعة الجعفري',
    name_en: 'Said bin Juma Al Jaafari',
    role: 'storekeeper',
    password: 'Store@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 420,
    lastSeen: { daysAgo: 1, at: '07:00' },
  },
  {
    employeeId: 'CN-2005',
    email: 'site.engineer@darwas.om',
    name_ar: 'م. فاطمة بنت ناصر الهاشمية',
    name_en: 'Eng. Fatma bint Nasser Al Hashmi',
    role: 'site_engineer',
    password: 'Site@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 180,
    lastSeen: { daysAgo: 1, at: '06:35' },
  },
  {
    employeeId: 'CN-2006',
    email: 'qs@darwas.om',
    name_ar: 'راجيش كومار',
    name_en: 'Rajesh Kumar',
    role: 'quantity_surveyor',
    password: 'Survey@2026',
    branchId: HQ_BRANCH_ID,
    joinedDaysAgo: 95,
    lastSeen: { daysAgo: 2, at: '09:15' },
  },

  // Restaurants & cafés — Muscat Branch 1 (South Al Mawaleh)
  {
    employeeId: 'RC-3001',
    email: 'cafe.manager@darwas.om',
    name_ar: 'عائشة بنت خلفان الوهيبية',
    name_en: 'Aisha bint Khalfan Al Wahaibi',
    role: 'restaurant_manager',
    password: 'Cafe@2026',
    pin: '1234',
    branchId: MUSCAT_BRANCH_ID,
    joinedDaysAgo: 330,
    lastSeen: { daysAgo: 1, at: '22:30' },
  },
  {
    employeeId: 'RC-3002',
    email: 'cashier@darwas.om',
    name_ar: 'محمد بن راشد الصلتي',
    name_en: 'Mohammed bin Rashid Al Salti',
    role: 'cashier',
    password: 'Cashier@2026',
    pin: '1111',
    branchId: MUSCAT_BRANCH_ID,
    joinedDaysAgo: 240,
    lastSeen: { daysAgo: 1, at: '23:10' },
  },
  {
    employeeId: 'RC-3003',
    email: 'waiter@darwas.om',
    name_ar: 'عمران خان',
    name_en: 'Imran Khan',
    role: 'waiter',
    password: 'Waiter@2026',
    pin: '2222',
    branchId: MUSCAT_BRANCH_ID,
    joinedDaysAgo: 120,
    lastSeen: { daysAgo: 1, at: '18:05' },
  },
  {
    employeeId: 'RC-3004',
    email: 'chef@darwas.om',
    name_ar: 'الشيف حسن المصري',
    name_en: 'Chef Hassan Al Masri',
    role: 'chef',
    password: 'Chef@2026',
    pin: '3333',
    branchId: MUSCAT_BRANCH_ID,
    joinedDaysAgo: 210,
    lastSeen: { daysAgo: 1, at: '11:40' },
  },
  {
    employeeId: 'RC-3005',
    email: 'barista@darwas.om',
    name_ar: 'ليلى بنت سالم الريامية',
    name_en: 'Laila bint Salim Al Riyami',
    role: 'barista',
    password: 'Barista@2026',
    pin: '4444',
    branchId: MUSCAT_BRANCH_ID,
    joinedDaysAgo: 60,
    lastSeen: { daysAgo: 1, at: '06:50' },
  },
];
