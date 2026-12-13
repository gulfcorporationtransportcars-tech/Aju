import { beforeEach, describe, expect, it } from 'vitest';
import { daysFromToday, todayISO } from '@/core/date';
import {
  addBranch,
  addCategory,
  addComplianceDoc,
  addLine,
  addMenuItem,
  addModifierGroup,
  complianceAlerts,
  complianceDocs,
  LEDGER,
  menuByCategory,
  openOrder,
  openShift,
  payOrder,
  recipeCost,
  recordExpense,
  renewComplianceDoc,
  setActiveBranch,
  setItemAvailability,
  setRecipe,
  starterTables,
  tableStates,
  updateBranch,
  updateCategory,
  updateComplianceDoc,
  updateDeliveryChannel,
  updateMenuItem,
  updateModifierGroup,
} from '..';
import { data, errorOf, lastAudit, ledger, ledgerByRef, must, orderById, resetAll, signIn, stockOf, T, takeaway } from './helpers';

beforeEach(resetAll);

describe('menu', () => {
  it('adds an item with sizes and modifier groups and sells it', () => {
    const item = must(
      addMenuItem({
        categoryId: 'cat_drinks',
        name_ar: 'سبانش لاتيه',
        name_en: 'Spanish latte',
        description_en: 'Espresso with condensed milk',
        price: 1800,
        sizes: [
          { name_ar: 'عادي', name_en: 'Regular', price: 1800 },
          { id: 'large', name_ar: 'كبير', name_en: 'Large', price: 2100 },
        ],
        defaultSizeId: 'large',
        modifierGroupIds: ['mod_extras'],
        prepMinutes: 4,
      }),
    );
    expect(item).toMatchObject({ station: 'barista', available: true, vatable: true, defaultSizeId: 'large', description_ar: 'Espresso with condensed milk' });
    expect(item.sizes).toHaveLength(2);
    expect(lastAudit()).toMatchObject({ action: 'create', entity: 'menu_item', entityId: item.id });
    const order = takeaway();
    expect(must(addLine(order.id, { itemId: item.id, modifierOptionIds: ['opt_shot'] }))).toMatchObject({ size: { id: 'large' }, unitPrice: 2400 });
    expect(menuByCategory(data())[1]!.items.map((i) => i.id)).toContain(item.id);
  });

  it('validates a menu item', () => {
    const base = { categoryId: 'cat_food', name_ar: 'طبق', name_en: 'Dish', price: 1000 };
    expect(errorOf(addMenuItem({ ...base, categoryId: 'nope' }))).toBe('category_not_found');
    expect(errorOf(addMenuItem({ ...base, name_ar: '', name_en: ' ' }))).toBe('name_required');
    expect(errorOf(addMenuItem({ ...base, price: 10.5 }))).toBe('invalid_price');
    expect(errorOf(addMenuItem({ ...base, sizes: [{ name_ar: '', name_en: '', price: 1 }] }))).toBe('invalid_sizes');
    expect(errorOf(addMenuItem({ ...base, sizes: [{ id: 'a', name_ar: 'أ', name_en: 'A', price: 1 }], defaultSizeId: 'b' }))).toBe('invalid_sizes');
    expect(errorOf(addMenuItem({ ...base, modifierGroupIds: ['nope'] }))).toBe('modifier_group_not_found');
    expect(errorOf(addMenuItem({ ...base, prepMinutes: 999 }))).toBe('invalid_prep_minutes');
    signIn('cashier');
    expect(errorOf(addMenuItem(base))).toBe('forbidden');
    // One language is enough: the other mirrors it.
    signIn('restaurant_manager');
    expect(must(addMenuItem({ ...base, name_ar: '' }))).toMatchObject({ name_ar: 'Dish', name_en: 'Dish', station: 'kitchen' });
  });

  it('updates prices without touching lines already keyed', () => {
    const order = takeaway([{ itemId: 'karak' }]);
    const updated = must(updateMenuItem('karak', { price: 350, prepMinutes: 2 }));
    expect(updated).toMatchObject({ price: 350, prepMinutes: 2, name_en: 'Karak' });
    expect(lastAudit().meta).toMatchObject({ price: 350, previousPrice: 300 });
    expect(orderById(order.id).lines[0]!.unitPrice).toBe(300);
    expect(must(addLine(order.id, { itemId: 'karak', note: 'new price' })).unitPrice).toBe(350);
    expect(errorOf(updateMenuItem('nope', { price: 1 }))).toBe('item_not_found');
    // Dropping the sizes drops their recipes too.
    expect(must(updateMenuItem('latte', { sizes: [] })).sizes).toBeUndefined();
    expect(data().recipes.filter((r) => r.itemId === 'latte').map((r) => r.sizeId)).toEqual([null]);
  });

  it('lets the kitchen, the bar and the till 86 an item', () => {
    for (const role of ['chef', 'barista', 'cashier'] as const) {
      signIn(role);
      expect(must(setItemAvailability('cake', false)).available).toBe(false);
      expect(must(setItemAvailability('cake', true)).available).toBe(true);
    }
    expect(lastAudit()).toMatchObject({ action: 'status', entity: 'menu_item', entityId: 'cake' });
    signIn('waiter');
    expect(errorOf(setItemAvailability('cake', false))).toBe('forbidden');
    signIn('chef');
    expect(errorOf(setItemAvailability('nope', false))).toBe('item_not_found');
  });

  it('manages categories and modifier groups', () => {
    const category = must(addCategory({ name_ar: 'العصائر', name_en: 'Juices', station: 'barista' }));
    expect(category).toMatchObject({ revenueClass: 'beverage', sortOrder: 3, active: true });
    expect(must(updateCategory(category.id, { name_en: 'Fresh juices', active: false }))).toMatchObject({ name_en: 'Fresh juices', name_ar: 'العصائر', active: false });
    expect(menuByCategory(data()).map((c) => c.category.id)).toEqual(['cat_food', 'cat_drinks']);
    expect(errorOf(addCategory({ name_ar: '', name_en: '', station: 'barista' }))).toBe('name_required');
    expect(errorOf(addCategory({ name_ar: 'س', name_en: 'S', station: 'oven' as never }))).toBe('invalid_station');
    expect(errorOf(updateCategory('nope', { name_en: 'X' }))).toBe('category_not_found');

    const group = must(
      addModifierGroup({
        name_ar: 'نوع الحليب',
        name_en: 'Milk type',
        min: 0,
        max: 1,
        options: [
          { name_ar: 'شوفان', name_en: 'Oat', price: 400, recipe: [{ ingredientId: 'ing_milk', qty: -200 }] },
          { name_ar: 'خالي الدسم', name_en: 'Skimmed', price: 0 },
        ],
      }),
    );
    expect(group.options[0]).toMatchObject({ price: 400, recipe: [{ ingredientId: 'ing_milk', qty: -200 }] });
    expect(errorOf(addModifierGroup({ name_ar: 'س', name_en: 'S', min: 2, max: 1, options: [{ name_ar: 'أ', name_en: 'A', price: 0 }] }))).toBe('invalid_min_max');
    expect(errorOf(addModifierGroup({ name_ar: 'س', name_en: 'S', min: 0, max: 1, options: [] }))).toBe('invalid_options');
    expect(errorOf(addModifierGroup({ name_ar: 'س', name_en: 'S', min: 0, max: 1, options: [{ name_ar: 'أ', name_en: 'A', price: -1 }] }))).toBe('invalid_price');
    expect(errorOf(addModifierGroup({ name_ar: 'س', name_en: 'S', min: 0, max: 1, options: [{ name_ar: 'أ', name_en: 'A', price: 0, recipe: [{ ingredientId: 'nope', qty: 1 }] }] }))).toBe(
      'ingredient_not_found',
    );
    expect(must(updateModifierGroup(group.id, { max: 2 })).max).toBe(2);
    expect(errorOf(updateModifierGroup('nope', { max: 2 }))).toBe('modifier_group_not_found');

    // An option that replaces an ingredient: oat milk instead of 200 ml of milk.
    must(updateMenuItem('latte', { modifierGroupIds: ['mod_extras', group.id] }));
    must(openShift({ openingFloat: 0 }));
    const order = takeaway();
    must(addLine(order.id, { itemId: 'latte', modifierOptionIds: [group.options[0]!.id] }));
    must(payOrder(order.id, [{ method: 'card', amount: 1900 }]));
    expect(stockOf('ing_milk').stockQty).toBe(10_000); // none used
    expect(stockOf('ing_beans').stockQty).toBe(2982);
  });

  it('sets, replaces and removes recipes', () => {
    const recipe = must(
      setRecipe('water', null, [
        { ingredientId: 'ing_milk', qty: 10 },
        { ingredientId: 'ing_milk', qty: 5 },
      ]),
    );
    expect(recipe).toEqual({ itemId: 'water', sizeId: null, lines: [{ ingredientId: 'ing_milk', qty: 15 }] });
    expect(recipeCost(data(), 'water')).toBe(9);
    must(setRecipe('latte', 'regular', [{ ingredientId: 'ing_beans', qty: 20 }]));
    expect(recipeCost(data(), 'latte', 'regular')).toBe(220);
    expect(recipeCost(data(), 'latte', 'large')).toBe(366);
    expect(must(setRecipe('water', null, []))).toBeNull();
    expect(recipeCost(data(), 'water')).toBe(0);
    expect(errorOf(setRecipe('nope', null, []))).toBe('item_not_found');
    expect(errorOf(setRecipe('latte', 'huge', []))).toBe('size_not_found');
    expect(errorOf(setRecipe('cake', null, [{ ingredientId: 'nope', qty: 1 }]))).toBe('ingredient_not_found');
    expect(errorOf(setRecipe('cake', null, [{ ingredientId: 'ing_milk', qty: -1 }]))).toBe('invalid_qty');
    // The chef keeps the recipes; the floor does not.
    signIn('cashier');
    expect(errorOf(setRecipe('cake', null, []))).toBe('forbidden');
    signIn('chef');
    must(setRecipe('cake', null, []));
  });
});

describe('compliance', () => {
  const licence = () =>
    must(
      addComplianceDoc({
        type: 'municipal_license',
        title_ar: 'الترخيص البلدي',
        title_en: 'Municipal licence',
        number: 'L3326069',
        issueDate: daysFromToday(-325),
        expiryDate: daysFromToday(40),
      }),
    );

  it('registers documents and raises renewal alerts sorted by expiry', () => {
    const doc = licence();
    expect(doc).toMatchObject({ branchId: 'BR1-MAWALEH', number: 'L3326069', history: [] });
    const card = (holderId: string, expiresIn: number) =>
      must(
        addComplianceDoc({
          type: 'health_card',
          title_ar: 'بطاقة صحية',
          title_en: 'Health card',
          number: `HC-${holderId}`,
          holderId,
          holderName_en: 'Staff member',
          issueDate: daysFromToday(expiresIn - 365),
          expiryDate: daysFromToday(expiresIn),
        }),
      );
    card('RC-3003', -6);
    card('RC-3004', 5);
    card('RC-3005', 24);
    card('RC-3002', 200);

    const alerts = complianceAlerts(data(), 60);
    expect(alerts.map((a) => [a.doc.number, a.daysLeft, a.status])).toEqual([
      ['HC-RC-3003', -6, 'expired'],
      ['HC-RC-3004', 5, 'critical'],
      ['HC-RC-3005', 24, 'warning'],
      ['L3326069', 40, 'ok'],
    ]);
    expect(complianceAlerts(data(), 30)).toHaveLength(3);
    expect(complianceDocs(data())).toHaveLength(5);
    expect(complianceDocs(data())[4]).toMatchObject({ daysLeft: 200, status: 'ok' });
    expect(alerts[1]!.doc).toMatchObject({ holderId: 'RC-3004', holderName_en: 'Staff member', holderName_ar: 'Staff member' });
  });

  it('renews a document, keeps the old period in its history and posts the fee', () => {
    const doc = licence();
    const renewed = must(renewComplianceDoc(doc.id, { issueDate: daysFromToday(40), expiryDate: daysFromToday(405), fee: 120_000 }));
    expect(renewed).toMatchObject({ number: 'L3326069', expiryDate: daysFromToday(405) });
    expect(renewed.history).toEqual([{ number: 'L3326069', issueDate: daysFromToday(-325), expiryDate: daysFromToday(40), renewedAt: expect.any(String), by: 'RC-3001' }]);
    expect(ledger().map((e) => [e.category, e.kind, e.amount, e.ref])).toEqual([[LEDGER.LICENSES_OTHER, 'overhead', 120_000, 'L3326069']]);
    expect(complianceAlerts(data(), 60)).toEqual([]);
    expect(must(renewComplianceDoc(doc.id, { number: 'L3326070', issueDate: daysFromToday(405), expiryDate: daysFromToday(770) })).number).toBe('L3326070');
    expect(must(updateComplianceDoc(doc.id, { notes: 'Original kept in the office safe' })).notes).toBe('Original kept in the office safe');
  });

  it('corrects a mistyped number or date without adding a period to the history, and audits what it replaced', () => {
    const doc = licence();
    const corrected = must(updateComplianceDoc(doc.id, { number: 'L3326096', expiryDate: daysFromToday(41) }));
    expect(corrected).toMatchObject({ number: 'L3326096', issueDate: doc.issueDate, expiryDate: daysFromToday(41) });
    expect(corrected.history).toEqual([]);
    expect(ledger()).toEqual([]);
    const entry = lastAudit();
    expect(entry).toMatchObject({ action: 'update', entity: 'compliance_doc', entityId: 'L3326096' });
    expect(entry?.summary_en).toContain('was L3326069');
    expect(entry?.meta).toMatchObject({ previousNumber: 'L3326069', previousExpiryDate: doc.expiryDate });
    expect(errorOf(updateComplianceDoc(doc.id, { number: '  ' }))).toBe('number_required');
    expect(errorOf(updateComplianceDoc(doc.id, { expiryDate: doc.issueDate }))).toBe('invalid_dates');
    expect(errorOf(updateComplianceDoc(doc.id, { issueDate: '2026-02-30' as never }))).toBe('invalid_dates');
    expect(data().compliance.find((d) => d.id === doc.id)?.number).toBe('L3326096'); // refusals changed nothing
    signIn('cashier');
    expect(errorOf(updateComplianceDoc(doc.id, { number: 'L1' }))).toBe('forbidden');
  });

  it('validates documents and renewals', () => {
    const base = { type: 'pest_control' as const, title_ar: 'عقد', title_en: 'Contract', number: 'PC-1', issueDate: daysFromToday(-10), expiryDate: daysFromToday(170) };
    expect(errorOf(addComplianceDoc({ ...base, type: 'passport' as never }))).toBe('invalid_type');
    expect(errorOf(addComplianceDoc({ ...base, title_ar: '', title_en: '' }))).toBe('title_required');
    expect(errorOf(addComplianceDoc({ ...base, number: ' ' }))).toBe('number_required');
    expect(errorOf(addComplianceDoc({ ...base, expiryDate: base.issueDate }))).toBe('invalid_dates');
    expect(errorOf(addComplianceDoc({ ...base, branchId: 'nope' }))).toBe('branch_not_found');
    const doc = must(addComplianceDoc(base));
    expect(errorOf(renewComplianceDoc(doc.id, { issueDate: todayISO(), expiryDate: todayISO() }))).toBe('invalid_dates');
    expect(errorOf(renewComplianceDoc(doc.id, { issueDate: todayISO(), expiryDate: daysFromToday(9), fee: 1.5 }))).toBe('invalid_amount');
    expect(errorOf(renewComplianceDoc('nope', { issueDate: todayISO(), expiryDate: daysFromToday(9) }))).toBe('document_not_found');
    signIn('cashier');
    expect(errorOf(addComplianceDoc(base))).toBe('forbidden');
  });
});

describe('branches', () => {
  it('adds a branch that shares the menu and starts with its own tables, stock, shifts and documents', () => {
    const branch = must(
      addBranch({ id: 'br2-qurum', name_ar: 'فرع القرم', name_en: 'Qurum branch', address_ar: 'القرم', address_en: 'Qurum', licenseNo: 'L4410022', activityCode: '561007' }),
    );
    expect(branch).toMatchObject({ id: 'BR2-QURUM', active: true, receiptFooter_en: '' });
    expect(branch.tables).toEqual(starterTables('BR2-QURUM'));
    expect(data().activeBranchId).toBe('BR1-MAWALEH');

    must(setActiveBranch('BR2-QURUM'));
    expect(tableStates(data()).map((t) => t.table.id)).toEqual(branch.tables.map((t) => t.id));
    // Same menu, its own (empty) shelves.
    const order = must(openOrder({ mode: 'dine_in', tableId: 'BR2-QURUM-T1' }));
    expect(order.branchId).toBe('BR2-QURUM');
    must(addLine(order.id, { itemId: 'karak' }));
    expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: 300 }]))).toBe('no_open_shift'); // branch 2 has no shift
    const shift = must(openShift({ openingFloat: 10_000 }));
    expect(shift.branchId).toBe('BR2-QURUM');
    must(payOrder(order.id, [{ method: 'cash', amount: 300 }]));
    expect(data().stock.find((s) => s.branchId === 'BR2-QURUM' && s.ingredientId === 'ing_milk')).toMatchObject({ stockQty: 0, shortQty: 45, batches: [] });
    expect(stockOf('ing_milk').stockQty).toBe(10_000); // branch 1 untouched
    expect(complianceDocs(data())).toEqual([]);
    // Ticket numbers run per branch.
    expect(order.ticketNo).toBe(1);

    must(setActiveBranch('BR1-MAWALEH'));
    expect(errorOf(openOrder({ mode: 'dine_in', tableId: 'BR2-QURUM-T1' }))).toBe('table_not_found');
    expect(must(openShift({ openingFloat: 0 })).branchId).toBe('BR1-MAWALEH'); // one open shift per branch
  });

  it('validates branches and floor plans', () => {
    const base = { id: 'BR3', name_ar: 'فرع', name_en: 'Branch', address_ar: 'ع', address_en: 'A', licenseNo: 'L1', activityCode: '561007' };
    expect(errorOf(addBranch({ ...base, id: 'x' }))).toBe('invalid_branch_id');
    expect(errorOf(addBranch({ ...base, id: 'BR1-MAWALEH' }))).toBe('duplicate_branch');
    expect(errorOf(addBranch({ ...base, name_ar: '', name_en: '' }))).toBe('name_required');
    expect(errorOf(addBranch({ ...base, licenseNo: '' }))).toBe('license_required');
    const table = { id: 'BR3-A', label: 'A', seats: 4, zone: 'indoor' as const, x: 10, y: 10, w: 20, h: 20, shape: 'rect' as const };
    expect(errorOf(addBranch({ ...base, tables: [table, { ...table, id: 'BR3-B' }] }))).toBe('invalid_tables'); // same label
    expect(errorOf(addBranch({ ...base, tables: [{ ...table, x: 90 }] }))).toBe('invalid_tables'); // off the grid
    expect(errorOf(addBranch({ ...base, tables: [{ ...table, id: T(1) }] }))).toBe('invalid_tables'); // id of another branch
    signIn('cashier');
    expect(errorOf(addBranch(base))).toBe('forbidden');
    expect(errorOf(setActiveBranch('BR1-MAWALEH'))).toBe('forbidden');
  });

  it('edits the floor plan but never removes an occupied table', () => {
    must(openOrder({ mode: 'dine_in', tableId: T(2) }));
    const tables = data().branches[0]!.tables;
    expect(errorOf(updateBranch('BR1-MAWALEH', { tables: tables.filter((t) => t.id !== T(2)) }))).toBe('table_occupied');
    const updated = must(updateBranch('BR1-MAWALEH', { tables: tables.filter((t) => t.id !== T(4)), receiptFooter_en: 'See you soon', phone: '+968 2400 0000' }));
    expect(updated.tables).toHaveLength(3);
    expect(updated).toMatchObject({ receiptFooter_en: 'See you soon', receiptFooter_ar: 'شكراً', phone: '+968 2400 0000' });
    expect(errorOf(updateBranch('BR1-MAWALEH', { active: false }))).toBe('branch_has_open_orders');
    expect(errorOf(updateBranch('nope', {}))).toBe('branch_not_found');
  });
});

describe('delivery channels and expenses', () => {
  it('changes a channel commission', () => {
    expect(must(updateDeliveryChannel('talabat', { commissionPct: 22.5 })).commissionPct).toBe(22.5);
    expect(must(updateDeliveryChannel('akeed', { active: true })).active).toBe(true);
    expect(errorOf(updateDeliveryChannel('talabat', { commissionPct: 80 }))).toBe('invalid_commission');
    expect(errorOf(updateDeliveryChannel('careem' as never, { active: true }))).toBe('channel_not_found');
  });

  it('records overhead expenses in the group ledger', () => {
    const { number } = must(recordExpense({ category: 'RENT', amount: 1_800_000, memo: { ar: 'إيجار ديسمبر', en: 'December rent' } }));
    expect(number).toMatch(/^EXP-\d{4}-00001$/);
    must(recordExpense({ category: 'UTILITIES', amount: 950_000, vat: 47_500, memo: 'Electricity' }));
    expect(ledgerByRef(number)[0]).toMatchObject({ category: LEDGER.RENT, kind: 'overhead', amount: 1_800_000, vat: 0, memo_en: 'December rent', memo_ar: 'إيجار ديسمبر', refType: 'expense' });
    expect(ledger()[1]).toMatchObject({ category: LEDGER.UTILITIES, vat: 47_500, memo_ar: 'Electricity' });
    expect(lastAudit()).toMatchObject({ action: 'post', entity: 'expense' });
    expect(errorOf(recordExpense({ category: 'FOOD_COST' as never, amount: 1, memo: 'x' }))).toBe('invalid_category');
    expect(errorOf(recordExpense({ category: 'RENT', amount: 0, memo: 'x' }))).toBe('invalid_amount');
    expect(errorOf(recordExpense({ category: 'RENT', amount: 100, memo: ' ' }))).toBe('memo_required');
    expect(errorOf(recordExpense({ category: 'RENT', amount: 100, memo: 'x', date: daysFromToday(2) }))).toBe('invalid_date');
    signIn('cashier');
    expect(errorOf(recordExpense({ category: 'RENT', amount: 100, memo: 'x' }))).toBe('forbidden');
  });
});
