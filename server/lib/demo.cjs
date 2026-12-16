/**
 * The demo's sign-in accounts, for the demo server only (`node server.cjs --demo`, `Start-Demo.bat`): the same
 * people, passwords and PINs as the app's device-mode demo (`src/core/auth/seed.ts`; `server/__tests__/rules.test.ts`
 * checks that the two lists match). A production server never creates them: its first start asks for the owner.
 */
'use strict';

const DAY_MS = 86_400_000;
/** Oman is UTC+4 all year. */
const OMAN_OFFSET_MS = 4 * 3_600_000;

const DEMO_ACCOUNTS = [
  {employeeId: 'DH-0001', email: 'owner@darwas.om', name_ar: 'سالم بن حمد الغيلاني', name_en: 'Salim bin Hamad Al Ghailani', role: 'super_admin', password: 'Darwas@2026', pin: '9999', branchId: 'HQ-SUR', joinedDaysAgo: 700, lastSeen: {daysAgo: 1, at: '21:40'}},
  {employeeId: 'LG-1001', email: 'logistics.manager@darwas.om', name_ar: 'خالد بن سعيد المخيني', name_en: 'Khalid bin Said Al Mukhaini', role: 'logistics_manager', password: 'Logistics@2026', pin: '1313', branchId: 'HQ-SUR', joinedDaysAgo: 610, lastSeen: {daysAgo: 0, at: '07:05'}},
  {employeeId: 'LG-1002', email: 'dispatch@darwas.om', name_ar: 'ناصر بن علي العلوي', name_en: 'Nasser bin Ali Al Alawi', role: 'dispatcher', password: 'Dispatch@2026', branchId: 'HQ-SUR', joinedDaysAgo: 540, lastSeen: {daysAgo: 0, at: '06:20'}},
  {employeeId: 'LG-1003', email: 'fleet@darwas.om', name_ar: 'راشد بن محمد الحارثي', name_en: 'Rashid bin Mohammed Al Harthi', role: 'fleet_supervisor', password: 'Fleet@2026', branchId: 'HQ-SUR', joinedDaysAgo: 480, lastSeen: {daysAgo: 1, at: '17:30'}},
  {employeeId: 'LG-1004', email: 'freight.accounts@darwas.om', name_ar: 'مريم بنت عبدالله السنانية', name_en: 'Maryam bint Abdullah Al Sinani', role: 'logistics_accountant', password: 'Accounts@2026', branchId: 'HQ-SUR', joinedDaysAgo: 395, lastSeen: {daysAgo: 1, at: '08:10'}},
  {employeeId: 'CN-2001', email: 'construction.manager@darwas.om', name_ar: 'م. أحمد بن سالم الفارسي', name_en: 'Eng. Ahmed bin Salim Al Farsi', role: 'construction_manager', password: 'Build@2026', pin: '4263', branchId: 'HQ-SUR', joinedDaysAgo: 650, lastSeen: {daysAgo: 1, at: '16:45'}},
  {employeeId: 'CN-2002', email: 'sales@darwas.om', name_ar: 'يوسف بن خميس البلوشي', name_en: 'Yousuf bin Khamis Al Balushi', role: 'sales_officer', password: 'Sales@2026', branchId: 'HQ-SUR', joinedDaysAgo: 300, lastSeen: {daysAgo: 1, at: '19:55'}},
  {employeeId: 'CN-2003', email: 'procurement@darwas.om', name_ar: 'هلال بن سيف الراشدي', name_en: 'Hilal bin Saif Al Rashdi', role: 'procurement_officer', password: 'Procure@2026', branchId: 'HQ-SUR', joinedDaysAgo: 270, lastSeen: {daysAgo: 1, at: '14:20'}},
  {employeeId: 'CN-2004', email: 'store@darwas.om', name_ar: 'سعيد بن جمعة الجعفري', name_en: 'Said bin Juma Al Jaafari', role: 'storekeeper', password: 'Store@2026', branchId: 'HQ-SUR', joinedDaysAgo: 420, lastSeen: {daysAgo: 1, at: '07:00'}},
  {employeeId: 'CN-2005', email: 'site.engineer@darwas.om', name_ar: 'م. فاطمة بنت ناصر الهاشمية', name_en: 'Eng. Fatma bint Nasser Al Hashmi', role: 'site_engineer', password: 'Site@2026', branchId: 'HQ-SUR', joinedDaysAgo: 180, lastSeen: {daysAgo: 1, at: '06:35'}},
  {employeeId: 'CN-2006', email: 'qs@darwas.om', name_ar: 'راجيش كومار', name_en: 'Rajesh Kumar', role: 'quantity_surveyor', password: 'Survey@2026', branchId: 'HQ-SUR', joinedDaysAgo: 95, lastSeen: {daysAgo: 2, at: '09:15'}},
  {employeeId: 'RC-3001', email: 'cafe.manager@darwas.om', name_ar: 'عائشة بنت خلفان الوهيبية', name_en: 'Aisha bint Khalfan Al Wahaibi', role: 'restaurant_manager', password: 'Cafe@2026', pin: '1234', branchId: 'BR1-MAWALEH', joinedDaysAgo: 330, lastSeen: {daysAgo: 1, at: '22:30'}},
  {employeeId: 'RC-3002', email: 'cashier@darwas.om', name_ar: 'محمد بن راشد الصلتي', name_en: 'Mohammed bin Rashid Al Salti', role: 'cashier', password: 'Cashier@2026', pin: '1111', branchId: 'BR1-MAWALEH', joinedDaysAgo: 240, lastSeen: {daysAgo: 1, at: '23:10'}},
  {employeeId: 'RC-3003', email: 'waiter@darwas.om', name_ar: 'عمران خان', name_en: 'Imran Khan', role: 'waiter', password: 'Waiter@2026', pin: '2222', branchId: 'BR1-MAWALEH', joinedDaysAgo: 120, lastSeen: {daysAgo: 1, at: '18:05'}},
  {employeeId: 'RC-3004', email: 'chef@darwas.om', name_ar: 'الشيف حسن المصري', name_en: 'Chef Hassan Al Masri', role: 'chef', password: 'Chef@2026', pin: '3333', branchId: 'BR1-MAWALEH', joinedDaysAgo: 210, lastSeen: {daysAgo: 1, at: '11:40'}},
  {employeeId: 'RC-3005', email: 'barista@darwas.om', name_ar: 'ليلى بنت سالم الريامية', name_en: 'Laila bint Salim Al Riyami', role: 'barista', password: 'Barista@2026', pin: '4444', branchId: 'BR1-MAWALEH', joinedDaysAgo: 60, lastSeen: {daysAgo: 1, at: '06:50'}},
];

/** An Oman-time instant some days ago; if that moment is still to come today, the day before (as the app does). */
function pastOmanInstant(daysAgo, at, now) {
  const omanToday = new Date(now + OMAN_OFFSET_MS).toISOString().slice(0, 10);
  const day = new Date(Date.parse(`${omanToday}T00:00:00Z`) - daysAgo * DAY_MS).toISOString().slice(0, 10);
  let instant = Date.parse(`${day}T${at}:00+04:00`);
  while (instant > now) instant -= DAY_MS;
  return new Date(instant).toISOString();
}

/**
 * The demo users as the server stores them (hashes included), built with `auth.buildUser` so they pass the same
 * rules as any account. Ids, opening dates and last sign-ins follow the app's demo (`usr_<employee id>`).
 *
 * @param {{ buildUser: (input: object) => Promise<{ user?: object, error?: string }> }} auth
 * @param {number} now
 */
async function buildDemoUsers(auth, now) {
  const users = [];
  for (const account of DEMO_ACCOUNTS) {
    const { lastSeen, joinedDaysAgo, ...input } = account;
    const built = await auth.buildUser(input);
    if (built.error) throw new Error(`Demo account ${account.employeeId}: ${built.error}`);
    users.push({
      ...built.user,
      id: `usr_${account.employeeId.toLowerCase()}`,
      createdAt: pastOmanInstant(joinedDaysAgo, '09:00', now),
      lastLoginAt: pastOmanInstant(lastSeen.daysAgo, lastSeen.at, now),
    });
  }
  return users;
}

module.exports = { DEMO_ACCOUNTS, buildDemoUsers, pastOmanInstant };
