/**
 * Strings shared by the procurement screens (purchase orders, goods receipt, suppliers, price comparison,
 * payables). Sector vocabulary — entity names, status labels, error text — comes from the data layer's
 * `messages.ts`; strings used by one screen only are declared beside that screen.
 */
import { defineMessages } from '@/core/i18n';

export const m = defineMessages({
  // documents and columns
  poNumber: { en: 'PO no.', ar: 'رقم أمر الشراء' },
  grnNumber: { en: 'GRN no.', ar: 'رقم إشعار الاستلام' },
  billNumber: { en: 'Bill no.', ar: 'رقم الفاتورة' },
  orderDate: { en: 'Order date', ar: 'تاريخ الأمر' },
  receiptDate: { en: 'Receipt date', ar: 'تاريخ الاستلام' },
  lines: { en: 'Lines', ar: 'البنود' },
  item: { en: 'Item', ar: 'الصنف' },
  unitCost: { en: 'Unit cost', ar: 'تكلفة الوحدة' },
  valueNetOmr: { en: 'Value before VAT (OMR)', ar: 'القيمة قبل الضريبة (ر.ع.)' },
  netOmr: { en: 'Net (OMR)', ar: 'الصافي (ر.ع.)' },
  vatOmr: { en: 'VAT (OMR)', ar: 'الضريبة (ر.ع.)' },
  totalOmr: { en: 'Total (OMR)', ar: 'الإجمالي (ر.ع.)' },
  paidOmr: { en: 'Paid (OMR)', ar: 'المدفوع (ر.ع.)' },
  balanceOmr: { en: 'Balance (OMR)', ar: 'الرصيد (ر.ع.)' },
  amountOmr: { en: 'Amount (OMR)', ar: 'المبلغ (ر.ع.)' },
  inputVat: { en: 'Input VAT {rate}%', ar: 'ضريبة المدخلات {rate}%' },
  inputVatPlain: { en: 'Input VAT', ar: 'ضريبة المدخلات' },
  totalInclVat: { en: 'Total incl. VAT', ar: 'الإجمالي شامل الضريبة' },
  noVatSupplier: {
    en: 'This supplier is not VAT-registered, so no input VAT is added.',
    ar: 'هذا المورّد غير مسجّل في ضريبة القيمة المضافة، لذا لا تُضاف ضريبة مدخلات.',
  },
  receivedPct: { en: 'Received', ar: 'نسبة الاستلام' },
  receivedBy: { en: 'Received by', ar: 'استلمها' },
  nextAction: { en: 'Next step', ar: 'الخطوة التالية' },
  terms: { en: '{days} from the bill date', ar: '{days} من تاريخ الفاتورة' },
  termsCash: { en: 'Payment on delivery', ar: 'الدفع عند التوريد' },
  leadDays: { en: '{days}', ar: '{days}' },
  sameDay: { en: 'Same day', ar: 'في اليوم نفسه' },
  late: { en: '{days} late', ar: 'متأخر {days}' },
  dueToday: { en: 'Due today', ar: 'يستحق اليوم' },
  onHandLine: { en: 'On hand {qty} {unit}', ar: 'المتوفر {qty} {unit}' },
  minLine: { en: 'minimum {qty}', ar: 'الحد الأدنى {qty}' },
  reorderLine: { en: 'reorder quantity {qty}', ar: 'كمية إعادة الطلب {qty}' },
  perUnit: { en: 'per {unit}', ar: 'لكل {unit}' },
  openSku: { en: 'Open the SKU file', ar: 'فتح ملف الصنف' },
  openSupplier: { en: 'Open the supplier file', ar: 'فتح ملف المورّد' },
  unknownSupplier: { en: 'Unknown supplier', ar: 'مورّد غير معروف' },

  // actions
  newPo: { en: 'New purchase order', ar: 'أمر شراء جديد' },
  editPo: { en: 'Edit order', ar: 'تعديل الأمر' },
  saveDraft: { en: 'Save draft', ar: 'حفظ كمسودة' },
  saveAndSubmit: { en: 'Save and submit for approval', ar: 'حفظ وإرسال للاعتماد' },
  submitForApproval: { en: 'Submit for approval', ar: 'إرسال للاعتماد' },
  approve: { en: 'Approve', ar: 'اعتماد' },
  reject: { en: 'Reject', ar: 'رفض' },
  cancelOrder: { en: 'Cancel order', ar: 'إلغاء الأمر' },
  closeShort: { en: 'Close with balance dropped', ar: 'إقفال مع إسقاط المتبقي' },
  receiveGoods: { en: 'Receive goods', ar: 'استلام بضاعة' },
  receive: { en: 'Receive', ar: 'استلام' },
  recordPayment: { en: 'Record payment', ar: 'تسجيل دفعة' },
  pay: { en: 'Pay', ar: 'سداد' },
  printPo: { en: 'Print purchase order', ar: 'طباعة أمر الشراء' },
  printGrn: { en: 'Print goods received note', ar: 'طباعة إشعار الاستلام' },
  comparePrices: { en: 'Compare prices', ar: 'مقارنة الأسعار' },
  backToOrders: { en: 'Purchase orders', ar: 'أوامر الشراء' },

  // toasts
  poSavedDraft: { en: 'Purchase order {number} saved as a draft', ar: 'تم حفظ أمر الشراء {number} كمسودة' },
  poUpdated: { en: 'Purchase order {number} updated', ar: 'تم تحديث أمر الشراء {number}' },
  poSubmitted: { en: 'Purchase order {number} submitted for approval', ar: 'تم إرسال أمر الشراء {number} للاعتماد' },
  poApproved: { en: 'Purchase order {number} approved', ar: 'تم اعتماد أمر الشراء {number}' },
  poRejected: { en: 'Purchase order {number} rejected', ar: 'تم رفض أمر الشراء {number}' },
  poCancelled: { en: 'Purchase order {number} cancelled', ar: 'تم إلغاء أمر الشراء {number}' },
  poClosed: { en: 'Purchase order {number} closed', ar: 'تم إقفال أمر الشراء {number}' },
  goodsReceived: { en: 'Goods received under {number}', ar: 'تم استلام البضاعة بالإشعار {number}' },
  paymentRecorded: { en: 'Payment recorded against {number}', ar: 'تم تسجيل الدفعة على {number}' },

  // confirmations and reasons
  submitTitle: { en: 'Submit {number} for approval?', ar: 'إرسال {number} للاعتماد؟' },
  submitBody: {
    en: 'The order of {total} to {supplier} goes to the division manager. It cannot be edited after that.',
    ar: 'يُرسل الأمر بقيمة {total} للمورّد {supplier} إلى مدير القطاع، ولا يمكن تعديله بعد ذلك.',
  },
  approveTitle: { en: 'Approve {number}?', ar: 'اعتماد {number}؟' },
  approveBody: {
    en: 'You are committing {total} (incl. VAT) to {supplier}. The warehouse can then receive goods against the order.',
    ar: 'أنت تلتزم بمبلغ {total} (شامل الضريبة) للمورّد {supplier}. بعدها يستطيع المستودع استلام البضاعة على الأمر.',
  },
  rejectTitle: { en: 'Reject {number}', ar: 'رفض {number}' },
  rejectBody: { en: 'The order is cancelled and the buyer sees your reason.', ar: 'يُلغى الأمر ويطّلع موظف المشتريات على السبب.' },
  cancelTitle: { en: 'Cancel {number}', ar: 'إلغاء {number}' },
  cancelBody: { en: 'Nothing has been received on this order. A cancelled order cannot be reopened.', ar: 'لم يُستلم شيء على هذا الأمر. الأمر الملغى لا يُعاد فتحه.' },
  closeTitle: { en: 'Close {number} with its balance dropped', ar: 'إقفال {number} مع إسقاط المتبقي' },
  closeBody: {
    en: 'The quantities not yet delivered ({value} before VAT) are dropped and the order is marked received.',
    ar: 'تُسقط الكميات التي لم تورَّد بعد ({value} قبل الضريبة) ويُعدّ الأمر مستلَماً.',
  },
  reason: { en: 'Reason', ar: 'السبب' },
  reasonPlaceholder: { en: 'Write the reason', ar: 'اكتب السبب' },
  keepOrder: { en: 'Keep the order', ar: 'إبقاء الأمر' },

  // payment dialog
  paymentFor: { en: 'Payment against {number}', ar: 'دفعة على {number}' },
  amountPaid: { en: 'Amount paid', ar: 'المبلغ المدفوع' },
  amountRequired: { en: 'Enter the amount paid.', ar: 'أدخل المبلغ المدفوع.' },
  payInFull: { en: 'Full balance', ar: 'كامل الرصيد' },
  paymentDate: { en: 'Payment date', ar: 'تاريخ الدفع' },
  dateBeforeBill: { en: 'The payment cannot be dated before the bill.', ar: 'لا يمكن أن يسبق تاريخ الدفع تاريخ الفاتورة.' },
  paymentReference: { en: 'Reference', ar: 'المرجع' },
  paymentReferenceHint: { en: 'Transfer or cheque number', ar: 'رقم التحويل أو الشيك' },
  balanceAfter: { en: 'Balance after this payment', ar: 'الرصيد بعد هذه الدفعة' },

  // not found / empty
  notFoundTitle: { en: 'This purchase order does not exist', ar: 'أمر الشراء هذا غير موجود' },
  notFoundBody: { en: 'It may have been opened from an old link. Go back to the register to find it.', ar: 'ربما فُتح من رابط قديم. ارجع إلى السجل للبحث عنه.' },
});
