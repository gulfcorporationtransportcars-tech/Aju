/** Strings the chart kit renders itself. Everything else arrives translated from the caller. */
import { defineMessages } from '@/core/i18n';

export const chartMessages = defineMessages({
  noData: { en: 'No data for this period', ar: 'لا توجد بيانات لهذه الفترة' },
  viewTable: { en: 'View as table', ar: 'عرض كجدول' },
  viewChart: { en: 'View as chart', ar: 'عرض كمخطط' },
  total: { en: 'Total', ar: 'الإجمالي' },
  other: { en: 'Other ({n})', ar: 'أخرى ({n})' },
  targetValue: { en: 'Target {value}', ar: 'الهدف {value}' },
  limitValue: { en: 'Limit {value}', ar: 'الحد الأقصى {value}' },
  share: { en: 'Share of total', ar: 'النسبة من الإجمالي' },
  less: { en: 'Less', ar: 'أقل' },
  more: { en: 'More', ar: 'أكثر' },
  noValue: { en: 'No value', ar: 'لا توجد قيمة' },
  legend: { en: 'Legend', ar: 'مفتاح المخطط' },
  toneGood: { en: 'On track', ar: 'ضمن المستهدف' },
  toneWarn: { en: 'Needs attention', ar: 'يحتاج إلى متابعة' },
  toneBad: { en: 'Critical', ar: 'حرِج' },
  describeSeries: { en: '{count} points. Series: {series}.', ar: 'عدد النقاط: {count}. السلاسل: {series}.' },
  describeRange: { en: 'Lowest {min}, highest {max}.', ar: 'أدنى قيمة {min}، وأعلى قيمة {max}.' },
  describeGrid: { en: '{rows} rows by {columns} columns.', ar: 'عدد الصفوف: {rows}، وعدد الأعمدة: {columns}.' },
  keyboardHint: { en: 'Use the arrow keys to read each value.', ar: 'استخدم مفاتيح الأسهم لقراءة كل قيمة.' },
});
