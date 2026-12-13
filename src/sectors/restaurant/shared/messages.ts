/** Strings of the café's shared pieces: the printed receipt and pro-forma bill (always in both languages). */
import { defineMessages } from '@/core/i18n';

export const paper = defineMessages({
  proForma: { en: 'Pro-forma bill', ar: 'فاتورة مبدئية' },
  proFormaNote: {
    en: 'Pro-forma bill, not a tax invoice. The tax invoice is issued on payment.',
    ar: 'فاتورة مبدئية وليست فاتورة ضريبية، وتصدر الفاتورة الضريبية عند الدفع.',
  },
  branch: { en: 'Branch', ar: 'الفرع' },
  cashier: { en: 'Cashier', ar: 'الكاشير' },
  waiter: { en: 'Waiter', ar: 'النادل' },
  orderType: { en: 'Order type', ar: 'نوع الطلب' },
  table: { en: 'Table', ar: 'الطاولة' },
  guests: { en: 'Guests', ar: 'الضيوف' },
  customer: { en: 'Customer', ar: 'الزبون' },
  car: { en: 'Car', ar: 'السيارة' },
  channel: { en: 'Channel', ar: 'القناة' },
  appRef: { en: 'App order', ar: 'طلب التطبيق' },
  order: { en: 'Order', ar: 'الطلب' },
  ticket: { en: 'Ticket', ar: 'التذكرة' },
  guest: { en: 'guest {n}', ar: 'الضيف {n}' },
  discountBy: { en: 'Discount approved by', ar: 'اعتمد الخصم' },
  status: { en: 'Status', ar: 'الحالة' },
  refunded: { en: 'Refunded', ar: 'مسترد' },
  refundDate: { en: 'Refunded on', ar: 'تاريخ الاسترداد' },
  reprint: { en: 'Reprinted', ar: 'إعادة طباعة' },
});
