/**
 * Strings shared by the screens of the billing module (invoices, contracts,
 * profitability, receivables, clients). Domain values — statuses, payment
 * methods, aging buckets, error messages — come from the sector's
 * `data/messages.ts`; page-specific strings sit beside each page.
 */
import { defineMessages } from '@/core/i18n';

export const m = defineMessages({
  // page names
  invoicesTitle: { en: 'Freight tax invoices', ar: 'فواتير الشحن الضريبية' },
  contractsTitle: { en: 'Monthly client contracts', ar: 'عقود العملاء الشهرية' },
  profitabilityTitle: { en: 'Trip profitability', ar: 'ربحية الرحلات' },
  receivablesTitle: { en: 'Receivables', ar: 'الذمم المدينة' },
  clientsTitle: { en: 'Clients', ar: 'العملاء' },

  // shared column and field labels
  invoiceDate: { en: 'Invoice date', ar: 'تاريخ الفاتورة' },
  net: { en: 'Net', ar: 'الصافي' },
  paidAmount: { en: 'Paid', ar: 'المدفوع' },
  route: { en: 'Route', ar: 'المسار' },
  deliveredOn: { en: 'Delivered', ar: 'تاريخ التسليم' },
  termsOnReceipt: { en: 'Due on receipt', ar: 'تُستحق عند الاستلام' },
  dueOn: { en: 'Due on {date}', ar: 'تُستحق في {date}' },
  overdueBy: { en: 'Overdue by {days}', ar: 'متأخرة منذ {days}' },
  oneDay: { en: '1 day', ar: 'يوم واحد' },
  manyDays: { en: '{n} days', ar: '{n} يوماً' },
  contractNo: { en: 'Contract no.', ar: 'رقم العقد' },
  month: { en: 'Month', ar: 'الشهر' },
  period: { en: 'Period', ar: 'الفترة' },
  allClients: { en: 'All clients', ar: 'كل العملاء' },
  allStatuses: { en: 'All statuses', ar: 'كل الحالات' },
  chooseClient: { en: 'Choose a client', ar: 'اختر عميلاً' },
  noLimit: { en: 'No limit', ar: 'بلا حد' },
  to: { en: 'to', ar: 'إلى' },
  openInvoice: { en: 'Open invoice {number}', ar: 'فتح الفاتورة {number}' },
  openTrip: { en: 'Open waybill {number}', ar: 'فتح البوليصة {number}' },
  reason: { en: 'Reason', ar: 'السبب' },
  goBack: { en: 'Go back', ar: 'رجوع' },

  // period filter
  periodAll: { en: 'All dates', ar: 'كل التواريخ' },
  periodMonth: { en: 'This month', ar: 'هذا الشهر' },
  periodLast30: { en: 'Last 30 days', ar: 'آخر 30 يوماً' },
  periodLast90: { en: 'Last 90 days', ar: 'آخر 90 يوماً' },
  periodFy: { en: 'This fiscal year', ar: 'السنة المالية الحالية' },
  periodCustom: { en: 'Custom dates', ar: 'تواريخ محددة' },
  periodFrom: { en: 'From date', ar: 'من تاريخ' },
  periodTo: { en: 'To date', ar: 'إلى تاريخ' },

  // actions and their toasts
  recordPayment: { en: 'Record payment', ar: 'تسجيل دفعة' },
  paymentRecorded: { en: 'Payment {receipt} recorded', ar: 'تم تسجيل الدفعة {receipt}' },
  invoiceWaybills: { en: 'Invoice waybills', ar: 'فوترة بوالص الشحن' },
  invoiceContractMonth: { en: 'Invoice contract month', ar: 'فوترة شهر عقد' },
  invoiceCreated: { en: 'Invoice {number} created', ar: 'تم إنشاء الفاتورة {number}' },
  createInvoice: { en: 'Create invoice', ar: 'إنشاء الفاتورة' },
  printTaxInvoice: { en: 'Print tax invoice', ar: 'طباعة الفاتورة الضريبية' },
  openStatement: { en: 'Open statement', ar: 'فتح كشف الحساب' },
});

/** Bilingual wording printed on paper (tax invoice and statement of account). */
export const doc = defineMessages({
  taxInvoice: { en: 'Tax Invoice', ar: 'فاتورة ضريبية' },
  /** An invoice issued while VAT was switched off: no VAT, so not a tax invoice. */
  plainInvoice: { en: 'Invoice', ar: 'فاتورة' },
  routeAndCargo: { en: 'Route and cargo', ar: 'المسار والبضاعة' },
  statement: { en: 'Statement of Account', ar: 'كشف حساب' },
  invoiceDate: { en: 'Invoice date', ar: 'تاريخ الفاتورة' },
  dueDate: { en: 'Due date', ar: 'تاريخ الاستحقاق' },
  paymentTerms: { en: 'Payment terms', ar: 'شروط السداد' },
  billedFor: { en: 'Billed for', ar: 'موضوع الفاتورة' },
  clientAccount: { en: 'Client account', ar: 'حساب العميل' },
  billTo: { en: 'Bill to', ar: 'الفاتورة إلى' },
  lineNo: { en: 'No.', ar: 'م' },
  description: { en: 'Description', ar: 'الوصف' },
  waybillNo: { en: 'Waybill no.', ar: 'رقم البوليصة' },
  route: { en: 'Route', ar: 'المسار' },
  amountOmr: { en: 'Amount (OMR)', ar: 'المبلغ (ر.ع.)' },
  paid: { en: 'Paid', ar: 'المدفوع' },
  balanceDue: { en: 'Balance due', ar: 'الرصيد المستحق' },
  stampPaid: { en: 'PAID', ar: 'مدفوعة' },
  stampPartlyPaid: { en: 'Partially paid', ar: 'مدفوعة جزئياً' },
  stampVoid: { en: 'VOID', ar: 'ملغاة' },
  stampOverdue: { en: 'Overdue', ar: 'متأخرة السداد' },
  preparedBy: { en: 'Prepared by', ar: 'أعدّها' },
  approvedBy: { en: 'Approved by', ar: 'اعتمدها' },
  receivedByCustomer: { en: 'Received by the customer', ar: 'استلمها العميل' },
  verification: { en: 'Invoice verification data', ar: 'بيانات التحقق من الفاتورة' },
  monthlyContract: { en: 'Monthly haulage contract', ar: 'عقد نقل شهري' },
  statementDate: { en: 'Statement date', ar: 'تاريخ الكشف' },
  statementPeriod: { en: 'Period', ar: 'الفترة' },
  allTransactions: { en: 'All transactions to date', ar: 'جميع الحركات حتى تاريخه' },
  creditLimit: { en: 'Credit limit', ar: 'الحد الائتماني' },
  date: { en: 'Date', ar: 'التاريخ' },
  reference: { en: 'Reference', ar: 'المرجع' },
  debit: { en: 'Invoiced (OMR)', ar: 'مدين (ر.ع.)' },
  credit: { en: 'Received (OMR)', ar: 'دائن (ر.ع.)' },
  balance: { en: 'Balance (OMR)', ar: 'الرصيد (ر.ع.)' },
  openingBalance: { en: 'Balance brought forward', ar: 'رصيد مرحّل' },
  closingBalance: { en: 'Closing balance', ar: 'الرصيد الختامي' },
  totals: { en: 'Totals', ar: 'المجاميع' },
  agingSummary: { en: 'Outstanding balance by age', ar: 'الرصيد القائم حسب العمر' },
  agingAsOf: { en: 'As of', ar: 'كما في' },
  totalOutstanding: { en: 'Total outstanding', ar: 'إجمالي الرصيد القائم' },
  accounts: { en: 'For the accounts department', ar: 'عن قسم الحسابات' },
  clientConfirmation: { en: 'Client confirmation of balance', ar: 'مصادقة العميل على الرصيد' },
  noTransactions: { en: 'No transactions in this period.', ar: 'لا توجد حركات في هذه الفترة.' },
});
