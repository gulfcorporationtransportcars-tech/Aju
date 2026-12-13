/**
 * Strings shared by the sales screens (counter, sales documents, customers, receivables).
 * Entity names, status labels and error texts come from the sector vocabulary in `data/messages.ts`;
 * strings used by one screen only are declared beside that screen.
 */
import { defineMessages } from '@/core/i18n';

export const m = defineMessages({
  // navigation
  salesDocuments: { en: 'Sales documents', ar: 'مستندات المبيعات' },
  backToSales: { en: 'Sales documents', ar: 'مستندات المبيعات' },
  backToCustomers: { en: 'Customers', ar: 'العملاء' },

  // documents
  quotationNo: { en: 'Quotation {number}', ar: 'عرض السعر {number}' },
  invoiceNo: { en: 'Tax invoice {number}', ar: 'الفاتورة الضريبية {number}' },
  receiptNo: { en: 'Receipt {number}', ar: 'الإيصال {number}' },
  notFoundTitle: { en: 'This document is not on file', ar: 'هذا المستند غير موجود' },
  notFoundBody: {
    en: 'It may have been removed, or the link is incomplete. Go back to the register and open it from there.',
    ar: 'ربما حُذف المستند أو أن الرابط غير مكتمل. ارجع إلى السجل وافتحه من هناك.',
  },
  customerNotFoundTitle: { en: 'This customer is not on file', ar: 'هذا العميل غير مسجَّل' },
  customerNotFoundBody: {
    en: 'The link may be incomplete. Go back to the customer list and open the account from there.',
    ar: 'ربما الرابط غير مكتمل. ارجع إلى قائمة العملاء وافتح الحساب من هناك.',
  },

  // actions
  newQuotation: { en: 'New quotation', ar: 'عرض سعر جديد' },
  newSalesOrder: { en: 'New sales order', ar: 'أمر بيع جديد' },
  send: { en: 'Send', ar: 'إرسال' },
  sendQuotation: { en: 'Send to customer', ar: 'إرسال إلى العميل' },
  acceptWithLpo: { en: 'Accept with LPO', ar: 'قبول بأمر شراء' },
  deliver: { en: 'Deliver', ar: 'تسليم' },
  createChallan: { en: 'Create delivery challan', ar: 'إنشاء إشعار تسليم' },
  invoice: { en: 'Invoice', ar: 'إصدار فاتورة' },
  createInvoice: { en: 'Create invoice', ar: 'إصدار فاتورة ضريبية' },
  recordPayment: { en: 'Record payment', ar: 'تسجيل دفعة' },
  duplicate: { en: 'Duplicate', ar: 'نسخ' },
  printA4: { en: 'Print A4 invoice', ar: 'طباعة الفاتورة A4' },
  printReceipt: { en: 'Print 80 mm receipt', ar: 'طباعة إيصال 80 مم' },
  openOrder: { en: 'Open order', ar: 'فتح أمر البيع' },

  // toasts
  quotationSaved: { en: 'Quotation {number} saved', ar: 'تم حفظ عرض السعر {number}' },
  quotationSent: { en: 'Quotation {number} sent', ar: 'تم إرسال عرض السعر {number}' },
  quotationAccepted: { en: 'Quotation accepted. Sales order {number} created', ar: 'تم قبول عرض السعر وإنشاء أمر البيع {number}' },
  orderCreated: { en: 'Sales order {number} created', ar: 'تم إنشاء أمر البيع {number}' },
  orderCreatedOverLimit: {
    en: 'Sales order {number} created over the credit limit with manager approval',
    ar: 'تم إنشاء أمر البيع {number} بتجاوز الحد الائتماني باعتماد المدير',
  },
  challanCreated: { en: 'Delivery challan {number} created. Stock deducted', ar: 'تم إنشاء إشعار التسليم {number} وخصم الكميات من المخزون' },
  invoiceCreated: { en: 'Tax invoice {number} issued', ar: 'تم إصدار الفاتورة الضريبية {number}' },
  paymentRecorded: { en: 'Payment recorded against {number}', ar: 'تم تسجيل الدفعة على الفاتورة {number}' },

  // columns and fields
  item: { en: 'Item', ar: 'الصنف' },
  lines: { en: 'Lines', ar: 'البنود' },
  lineCount: { en: 'Lines: {n}', ar: 'عدد البنود: {n}' },
  valueOmr: { en: 'Value (OMR)', ar: 'القيمة (ر.ع.)' },
  totalOmr: { en: 'Total (OMR)', ar: 'الإجمالي (ر.ع.)' },
  paidOmr: { en: 'Paid (OMR)', ar: 'المدفوع (ر.ع.)' },
  balanceOmr: { en: 'Balance (OMR)', ar: 'الرصيد (ر.ع.)' },
  priceOmr: { en: 'Unit price (OMR)', ar: 'سعر الوحدة (ر.ع.)' },
  discountPct: { en: 'Discount %', ar: 'الخصم %' },
  nextAction: { en: 'Next step', ar: 'الخطوة التالية' },
  orderDate: { en: 'Order date', ar: 'تاريخ الأمر' },
  paymentType: { en: 'Payment type', ar: 'نوع السداد' },
  cashInvoice: { en: 'Cash', ar: 'نقدي' },
  creditInvoice: { en: 'Credit', ar: 'آجل' },
  stockOnHand: { en: 'Stock on hand', ar: 'المتوفر في المخزون' },
  tier: { en: 'Price tier', ar: 'فئة السعر' },
  cashTerms: { en: 'Cash on delivery', ar: 'نقداً عند الاستلام' },
  contact: { en: 'Contact person', ar: 'الشخص المسؤول' },
  crNumber: { en: 'C.R. no.', ar: 'رقم السجل التجاري' },
  vatinNumber: { en: 'VATIN', ar: 'رقم التعريف الضريبي' },
  preparedBy: { en: 'Prepared by', ar: 'أعدّه' },
  directOrder: { en: 'Direct order', ar: 'أمر مباشر' },
  awaitingInvoice: { en: 'Awaiting invoice', ar: 'بانتظار الفوترة' },
  invoiced: { en: 'Invoiced', ar: 'مفوتر' },
  notSet: { en: 'Not recorded', ar: 'غير مسجَّل' },
  filterStatus: { en: 'Filter by status', ar: 'تصفية حسب الحالة' },
  allStatuses: { en: 'All statuses', ar: 'كل الحالات' },

  // line editor
  addLine: { en: 'Add line', ar: 'إضافة بند' },
  removeLine: { en: 'Remove line', ar: 'حذف البند' },
  chooseSku: { en: 'Search by name or SKU code', ar: 'ابحث بالاسم أو رمز الصنف' },
  skuHint: { en: '{code}, {stock} {unit} on hand, {price}', ar: '{code}، المتوفر {stock} {unit}، {price}' },
  unitWithFactor: { en: '{unit} ({factor} {base})', ar: '{unit} ({factor} {base})' },
  onHandInUnit: { en: 'On hand: {qty} {unit}', ar: 'المتوفر: {qty} {unit}' },
  listPriceOf: { en: '{tier} price {price}', ar: 'سعر {tier} {price}' },
  resetPrice: { en: 'Use list price', ar: 'استخدام سعر القائمة' },
  enterPrice: { en: 'Enter a unit price.', ar: 'أدخل سعر الوحدة.' },
  enterQty: { en: 'Enter a quantity above zero.', ar: 'أدخل كمية أكبر من صفر.' },
  shortOfStock: {
    en: 'Only {qty} {unit} on hand. The order can be taken now and delivered when stock arrives.',
    ar: 'المتوفر {qty} {unit} فقط. يمكن تسجيل الطلب الآن وتسليمه عند وصول البضاعة.',
  },
  nonTaxable: { en: 'Non-taxable amount', ar: 'المبلغ غير الخاضع للضريبة' },
  noLinesYet: { en: 'Add the first line to see the totals.', ar: 'أضف البند الأول لتظهر الإجماليات.' },

  // customer card and credit
  chooseCustomer: { en: 'Search customers by name or phone', ar: 'ابحث عن العميل بالاسم أو الهاتف' },
  customerRequired: { en: 'Choose a customer.', ar: 'اختر العميل.' },
  creditPosition: { en: 'Credit position', ar: 'الوضع الائتماني' },
  receivablesNow: { en: 'Unpaid invoices', ar: 'فواتير غير مسددة' },
  openOrdersNow: { en: 'Orders not yet invoiced', ar: 'أوامر لم تُفوتر بعد' },
  thisDocument: { en: 'This document', ar: 'هذا المستند' },
  afterThisDocument: { en: 'Credit used after it', ar: 'الائتمان المستخدم بعده' },
  overLimitBy: { en: 'Over the limit by', ar: 'تجاوز الحد بمبلغ' },
  creditUsage: { en: 'Credit used: {pct}', ar: 'نسبة استخدام الائتمان: {pct}' },
  cashCustomerNote: { en: 'Cash customer. Invoices are paid on delivery.', ar: 'عميل نقدي: تُسدَّد الفواتير عند التسليم.' },
  wouldExceedWarn: {
    en: 'This takes the account over its credit limit. It can only be saved with the manager’s approval.',
    ar: 'هذا المستند يتجاوز الحد الائتماني للحساب، ولا يُحفظ إلا باعتماد المدير.',
  },
  exceedOnAccept: {
    en: 'Accepting this quotation would take the account over its credit limit, so the order will need the manager’s approval.',
    ar: 'قبول هذا العرض سيتجاوز الحد الائتماني للحساب، وسيحتاج أمر البيع إلى اعتماد المدير.',
  },
  alreadyOverLimit: { en: 'The account is already over its credit limit.', ar: 'الحساب متجاوز لحده الائتماني حالياً.' },

  // credit override dialog
  creditExceededTitle: { en: 'Credit limit exceeded', ar: 'تجاوز الحد الائتماني' },
  creditExceededBody: {
    en: '{customer} does not have enough available credit for this order.',
    ar: 'الائتمان المتاح للعميل {customer} لا يكفي لهذا الطلب.',
  },
  thisOrderAdds: { en: 'This order adds', ar: 'يضيف هذا الطلب' },
  approveOverLimit: { en: 'Approve over limit', ar: 'اعتماد تجاوز الحد' },
  managerApprovalNote: {
    en: 'As the manager you can approve this order over the limit. The approval is recorded on the order and in the audit trail.',
    ar: 'بصفتك المدير يمكنك اعتماد هذا الطلب بتجاوز الحد. يُسجَّل الاعتماد على أمر البيع وفي سجل التدقيق.',
  },
  askManager: {
    en: 'Ask the division manager to approve it. The manager can type their PIN here, or collect a payment from the customer first.',
    ar: 'اطلب من مدير القطاع اعتماده. يمكن للمدير إدخال رمزه السري هنا، أو حصّل دفعة من العميل أولاً.',
  },
  managerPin: { en: 'Manager PIN', ar: 'الرمز السري للمدير' },
  pinRejected: { en: 'This PIN does not belong to a manager of the division.', ar: 'هذا الرمز لا يخص مديراً في القطاع.' },
  pinLocked: {
    en: 'Too many wrong PINs. Try again in {seconds} seconds.',
    ar: 'محاولات خاطئة كثيرة. حاول مجدداً بعد {seconds} ثانية.',
  },

  // discount approval
  discountApprovalTitle: { en: 'Manager approval for this discount', ar: 'اعتماد المدير لهذا الخصم' },
  discountApprovalBody: {
    en: 'A sales officer may give up to {pct} discount on the list price. Beyond that, below cost or free of charge, the manager approves.',
    ar: 'يمكن لموظف المبيعات منح خصم حتى {pct} من سعر القائمة. وما زاد على ذلك أو البيع بأقل من التكلفة أو بلا مقابل يعتمده المدير.',
  },
  deepestDiscount: { en: 'Largest discount on a line', ar: 'أكبر خصم على بند' },
  allowedDiscount: { en: 'Allowed without approval', ar: 'المسموح دون اعتماد' },
  belowCostNote: { en: 'A line is priced below the cost of the goods.', ar: 'سعر أحد البنود أقل من تكلفة البضاعة.' },
  zeroTotalNote: { en: 'The document is free of charge.', ar: 'المستند بلا مقابل.' },
  discountNeedsManager: {
    en: 'This discount needs the manager’s approval. The manager types their PIN when you continue.',
    ar: 'هذا الخصم يحتاج إلى اعتماد المدير، ويُدخل المدير رمزه السري عند المتابعة.',
  },
  discountManagerNote: {
    en: 'You are signed in as the manager: the discount is approved in your name and recorded in the audit trail.',
    ar: 'أنت مسجّل بصفة المدير: يُعتمد الخصم باسمك ويُسجَّل في سجل التدقيق.',
  },
  approveDiscount: { en: 'Approve and continue', ar: 'اعتماد ومتابعة' },
  discountApproved: { en: 'Discount approved by {name}', ar: 'اعتمد الخصم {name}' },

  // printing
  print: { en: 'Print', ar: 'طباعة' },
  printInvoiceNo: { en: 'Print invoice {number}', ar: 'طباعة الفاتورة {number}' },
  paperA4: { en: 'A4 invoice', ar: 'فاتورة A4' },
  paper80: { en: '80 mm receipt', ar: 'إيصال 80 مم' },
  paperChoice: { en: 'Paper', ar: 'الورق' },

  // payment dialog
  paymentFor: { en: 'Payment against {number}', ar: 'دفعة على الفاتورة {number}' },
  paymentDate: { en: 'Payment date', ar: 'تاريخ الدفعة' },
  paymentReference: { en: 'Reference', ar: 'المرجع' },
  paymentReferenceHint: { en: 'Cheque number, transfer reference or receipt number.', ar: 'رقم الشيك أو مرجع التحويل أو رقم الإيصال.' },
  amountReceived: { en: 'Amount received', ar: 'المبلغ المستلم' },
  payInFull: { en: 'Full balance', ar: 'كامل الرصيد' },
  amountRequired: { en: 'Enter the amount received.', ar: 'أدخل المبلغ المستلم.' },
  dateBeforeInvoice: { en: 'The payment cannot be dated before the invoice.', ar: 'لا يمكن أن يسبق تاريخ الدفعة تاريخ الفاتورة.' },
  balanceAfter: { en: 'Balance after this payment', ar: 'الرصيد بعد هذه الدفعة' },

  // delivery dialog
  challanFor: { en: 'Delivery against {number}', ar: 'تسليم على أمر البيع {number}' },
  challanIntro: {
    en: 'Enter what leaves the warehouse now. Stock is deducted when the challan is created.',
    ar: 'أدخل الكميات التي تخرج من المستودع الآن. تُخصم من المخزون عند إنشاء الإشعار.',
  },
  deliverNow: { en: 'Deliver now', ar: 'يُسلَّم الآن' },
  deliverAllAvailable: { en: 'Fill what stock allows', ar: 'تعبئة المتاح من المخزون' },
  clearQuantities: { en: 'Clear quantities', ar: 'مسح الكميات' },
  dispatchDate: { en: 'Dispatch date', ar: 'تاريخ التسليم' },
  receiverName: { en: 'Receiver at the customer', ar: 'اسم المستلم لدى العميل' },
  driverName: { en: 'Driver name', ar: 'اسم السائق' },
  onlyOnHand: { en: 'Only {qty} {unit} on hand.', ar: 'المتوفر {qty} {unit} فقط.' },
  nothingRemaining: { en: 'Fully delivered', ar: 'سُلِّم بالكامل' },
  enterDeliveryQty: { en: 'Enter a quantity for at least one line.', ar: 'أدخل كمية لبند واحد على الأقل.' },
  dateBeforeOrder: { en: 'The dispatch date cannot be before the order date.', ar: 'لا يمكن أن يسبق تاريخ التسليم تاريخ أمر البيع.' },

  // invoice dialog
  invoiceFor: { en: 'Tax invoice for {number}', ar: 'فاتورة ضريبية لأمر البيع {number}' },
  invoiceIntro: {
    en: 'The invoice covers the delivered quantities that are not invoiced yet.',
    ar: 'تشمل الفاتورة الكميات المسلَّمة التي لم تُفوتر بعد.',
  },
  challansToInvoice: { en: 'Deliveries to invoice', ar: 'التسليمات المراد فوترتها' },
  dueOn: { en: 'Due on {date}', ar: 'تستحق في {date}' },
  paidOnIssue: { en: 'Paid in full when issued', ar: 'تُسدَّد بالكامل عند الإصدار' },
  chooseChallan: { en: 'Choose at least one delivery.', ar: 'اختر تسليماً واحداً على الأقل.' },

  // accept dialog
  acceptTitle: { en: 'Accept quotation {number}', ar: 'قبول عرض السعر {number}' },
  acceptIntro: {
    en: 'Accepting creates the sales order at the quoted prices. Record the customer’s LPO so the delivery and the invoice can refer to it.',
    ar: 'القبول ينشئ أمر البيع بالأسعار المعروضة. سجّل أمر الشراء الصادر من العميل ليُشار إليه في التسليم والفاتورة.',
  },
  lpoOptional: { en: 'Optional for cash customers.', ar: 'اختياري للعملاء النقديين.' },
  lpoRequiredCredit: { en: 'Required for credit accounts.', ar: 'مطلوب لحسابات الآجل.' },
  acceptAndCreate: { en: 'Accept and create order', ar: 'قبول وإنشاء أمر البيع' },
  lpoDateFuture: { en: 'The LPO date cannot be in the future.', ar: 'لا يمكن أن يكون تاريخ أمر الشراء في المستقبل.' },

  // sales order form
  orderFormIntro: {
    en: 'For an LPO received without a quotation. Prices follow the customer’s tier unless you change them.',
    ar: 'لأمر شراء ورد من العميل دون عرض سعر. الأسعار تتبع فئة العميل ما لم تغيّرها.',
  },
  deliveryAddress: { en: 'Delivery address', ar: 'عنوان التسليم' },
  createOrder: { en: 'Create sales order', ar: 'إنشاء أمر البيع' },
});
