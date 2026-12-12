/**
 * Sample documents for the print kit gallery — realistic bilingual Omani
 * content with dates relative to today. Each one is a complete, working
 * example of how a sector builds its own document.
 */
import { MUSCAT_BRANCH_ID } from '@/core/company';
import { addDays, addMonths, atOmanTime, endOfMonth, formatDate, formatDateTime, formatNumber, todayISO } from '@/core/date';
import { common } from '@/core/i18n/common';
import { computeTotals, formatAmount, lineTotal, omr, sumBy } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import { Bi, type BiText } from './Bi';
import { DocKeyValues, DocSection, DocTable, DocTotals, DocumentSheet, type DocTableColumn } from './DocumentSheet';
import { ThermalReceipt, ThermalReport, type ThermalReceiptLine } from './ThermalReceipt';

/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (date: ISODate) => <span className="doc-num">{formatDate(date, 'en', 'short')}</span>;
const figure = (value: Baisa) => <span className="doc-num">{formatAmount(value)}</span>;
const count = (value: number) => <span className="doc-num">{formatNumber(value, { maxDecimals: 3 })}</span>;
const code = (value: string) => <span className="doc-num">{value}</span>;
/** Left-to-right mark: keeps a phone number in reading order inside Arabic text. */
const LRM = '\u200E';
/**
 * Non-breaking spaces between a figure and its unit and around "×", so a table row never ends with a
 * stranded "6 m" or a dimension split over two lines. Worth doing to product names before they reach paper.
 */
const glue = (text: string) =>
  text.replace(/(\d)\s(?=[^\s\d(),،]{1,6}(?:[\s),،.]|$))/gu, '$1\u00A0').replace(/\s×\s/g, '\u00A0×\u00A0');
const glued = <T extends { name_en: string; name_ar: string }>(line: T): T => ({
  ...line,
  name_en: glue(line.name_en),
  name_ar: glue(line.name_ar),
});

const UNIT = {
  trip: { en: 'Trip', ar: 'رحلة' },
  hour: { en: 'Hour', ar: 'ساعة' },
  lot: { en: 'Lot', ar: 'مقطوعية' },
  ton: { en: 'Ton', ar: 'طن' },
  piece: { en: 'Pc', ar: 'حبة' },
  bag: { en: 'Bag', ar: 'كيس' },
  m3: { en: 'm³', ar: 'م³' },
  m2: { en: 'm²', ar: 'م²' },
  sheet: { en: 'Sheet', ar: 'لوح' },
  roll: { en: 'Roll', ar: 'لفة' },
  coil: { en: 'Coil', ar: 'لفة' },
  carton: { en: 'Carton', ar: 'كرتون' },
  drum: { en: 'Drum', ar: 'برميل' },
  bundle: { en: 'Bundle', ar: 'ربطة' },
} as const satisfies Record<string, BiText>;

interface PricedLine {
  name_en: string;
  name_ar: string;
  qty: number;
  unit: BiText;
  unitPrice: Baisa;
}

const amountOf = (line: PricedLine) => lineTotal(line.unitPrice, line.qty);

/** Columns shared by the invoice and the quotation: #, description in both languages, qty, unit, price, amount. */
const pricedColumns: readonly DocTableColumn<PricedLine>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_line, index) => count(index + 1), width: '8mm' },
  { key: 'en', header: { en: 'Description', ar: '' }, cell: (line) => line.name_en },
  { key: 'ar', header: { en: '', ar: 'الوصف' }, cell: (line) => line.name_ar, align: 'end' },
  { key: 'qty', header: common.qty, cell: (line) => count(line.qty), align: 'end', width: '14mm' },
  { key: 'unit', header: common.unit, cell: (line) => <Bi en={line.unit.en} ar={line.unit.ar} className="bi--inline" />, width: '22mm' },
  { key: 'price', header: common.unitPrice, cell: (line) => figure(line.unitPrice), align: 'end', width: '20mm' },
  { key: 'amount', header: common.amountOmr, cell: (line) => figure(amountOf(line)), align: 'end', width: '24mm' },
];

/* --------------------------- (a) freight tax invoice ----------------------- */

export const INVOICE_NUMBER = 'INV-2026-00184';

const invoiceLines: readonly PricedLine[] = [
  {
    name_en: 'Freight, Sohar Port to Sur (40 ft flatbed trailer)',
    name_ar: 'نقل من ميناء صحار إلى صور (مقطورة مسطحة 40 قدماً)',
    qty: 3,
    unit: UNIT.trip,
    unitPrice: omr(185),
  },
  {
    name_en: 'Freight, Rusayl to Ibra (20 m³ tipper)',
    name_ar: 'نقل من الرسيل إلى إبراء (قلاب 20 م³)',
    qty: 5,
    unit: UNIT.trip,
    unitPrice: omr(62.5),
  },
  { name_en: 'Loading and unloading labour', name_ar: 'عمالة التحميل والتنزيل', qty: 16, unit: UNIT.hour, unitPrice: omr(3.5) },
  { name_en: 'Mobile crane hire, 25 t', name_ar: 'استئجار رافعة متنقلة 25 طناً', qty: 6, unit: UNIT.hour, unitPrice: omr(18) },
  { name_en: 'Detention at the consignee site', name_ar: 'انتظار في موقع المستلم', qty: 4, unit: UNIT.hour, unitPrice: omr(7.5) },
  { name_en: 'Port gate pass and handling fees', name_ar: 'رسوم تصريح بوابة الميناء والمناولة', qty: 1, unit: UNIT.lot, unitPrice: omr(24.75) },
].map(glued);

export function SampleInvoice() {
  const vat = useVat();
  const today = todayISO();
  const issued = addDays(today, -6);
  const totals = computeTotals(
    invoiceLines.map((line) => ({ amount: amountOf(line) })),
    { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, discount: omr(36.25) },
  );
  const paid = omr(500);
  return (
    <DocumentSheet
      title={common.taxInvoice}
      number={INVOICE_NUMBER}
      status={{ en: 'Partially paid', ar: 'مدفوعة جزئياً' }}
      meta={[
        { label: { en: 'Invoice date', ar: 'تاريخ الفاتورة' }, value: day(issued) },
        { label: common.dueDate, value: day(addDays(issued, 30)) },
        { label: { en: 'Payment terms', ar: 'شروط الدفع' }, value: <Bi en="Net 30 days" ar="30 يوماً من تاريخ الفاتورة" /> },
        { label: { en: 'Customer order', ar: 'أمر شراء العميل' }, value: code('PO-4471/2026') },
        { label: { en: 'Waybills', ar: 'بوالص الشحن' }, value: code('WB-2026-00304 – 00311') },
        { label: { en: 'Account manager', ar: 'مسؤول الحساب' }, value: <Bi en="Said Al Ghailani" ar="سعيد الغيلاني" /> },
      ]}
      parties={[
        {
          heading: { en: 'Bill to', ar: 'الفاتورة إلى' },
          lines: [
            <Bi en="Al Maha Building Materials Trading LLC" ar="المها لتجارة مواد البناء ش م م" />,
            <Bi en="Way 3512, Al Wadi Al Kabir Industrial Area, Muscat" ar="سكة 3512، المنطقة الصناعية بالوادي الكبير، مسقط" />,
            <Bi en="C.R. No. 1187542, VATIN OM1100084216" ar="س.ت 1187542، رقم التعريف الضريبي OM1100084216" />,
            <Bi en="Attn. Hamad Al Rawahi, +968 9244 1830" ar={`عناية: حمد الرواحي، ${LRM}+968 9244 1830`} />,
          ],
        },
      ]}
      totals={
        <DocTotals
          totals={totals}
          extraRows={[
            { label: common.paid, value: paid, negative: true },
            { label: common.balanceDue, value: totals.total - paid, emphasis: true },
          ]}
        />
      }
      amountInWords={totals.total}
      notes={{
        en: 'Payment by bank transfer or cheque payable to Darwas Al Hadithah LLC. Please quote the invoice number with your payment.\nFreight is carried under the company’s standard conditions of carriage.',
        ar: 'السداد بتحويل بنكي أو بشيك باسم درواس الحديثة ش م م، مع ذكر رقم الفاتورة عند السداد.\nتُنقل البضائع وفق شروط النقل المعتمدة لدى الشركة.',
      }}
      qr={{
        value: `Darwas Al Hadithah LLC|TIN 1367238|${INVOICE_NUMBER}|${issued}|Total OMR ${formatAmount(totals.total)}|VAT OMR ${formatAmount(totals.vat)}`,
        caption: { en: 'Invoice verification data', ar: 'بيانات التحقق من الفاتورة' },
      }}
      signatures={[
        { en: 'Prepared by', ar: 'أعدّها' },
        { en: 'Approved by', ar: 'اعتمدها' },
        { en: 'Received by the customer', ar: 'استلمها العميل' },
      ]}
    >
      <DocTable columns={pricedColumns} rows={invoiceLines} rowKey={(line) => line.name_en} />
    </DocumentSheet>
  );
}

/* ------------------------ (b) waybill / delivery note ---------------------- */

export const WAYBILL_NUMBER = 'WB-2026-00311';

interface CargoLine {
  name_en: string;
  name_ar: string;
  qty: number;
  unit: BiText;
  weightKg: number;
}

const cargo: readonly CargoLine[] = [
  { name_en: 'Steel reinforcing bars 12 mm × 12 m', name_ar: 'حديد تسليح 12 ملم × 12 م', qty: 8, unit: UNIT.bundle, weightKg: 16000 },
  { name_en: 'Steel reinforcing bars 16 mm × 12 m', name_ar: 'حديد تسليح 16 ملم × 12 م', qty: 4, unit: UNIT.bundle, weightKg: 8000 },
  { name_en: 'Welded wire mesh A142, 2.4 × 6 m', name_ar: 'شبك حديد ملحوم A142، 2.4 × 6 م', qty: 40, unit: UNIT.sheet, weightKg: 1900 },
  { name_en: 'Binding wire 1.25 mm, 25 kg coils', name_ar: 'سلك رباط 1.25 ملم، لفات 25 كجم', qty: 20, unit: UNIT.coil, weightKg: 500 },
].map(glued);

const cargoColumns: readonly DocTableColumn<CargoLine>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_line, index) => count(index + 1), width: '8mm' },
  { key: 'en', header: { en: 'Description of goods', ar: '' }, cell: (line) => line.name_en },
  { key: 'ar', header: { en: '', ar: 'وصف البضاعة' }, cell: (line) => line.name_ar, align: 'end' },
  { key: 'qty', header: { en: 'Packages', ar: 'عدد الطرود' }, cell: (line) => count(line.qty), align: 'end', width: '18mm' },
  { key: 'unit', header: common.unit, cell: (line) => <Bi en={line.unit.en} ar={line.unit.ar} className="bi--inline" />, width: '24mm' },
  { key: 'weight', header: { en: 'Gross weight (kg)', ar: 'الوزن القائم (كجم)' }, cell: (line) => count(line.weightKg), align: 'end', width: '28mm' },
];

export function SampleWaybill() {
  const today = todayISO();
  const trackingUrl = `${typeof window === 'undefined' ? '' : window.location.origin}/track/${WAYBILL_NUMBER}`;
  return (
    <DocumentSheet
      title={{ en: 'Waybill and delivery note', ar: 'بوليصة شحن وإشعار تسليم' }}
      number={WAYBILL_NUMBER}
      status={{ en: 'In transit', ar: 'في الطريق' }}
      meta={[
        { label: { en: 'Waybill date', ar: 'تاريخ البوليصة' }, value: day(today) },
        { label: { en: 'Loaded at', ar: 'وقت التحميل' }, value: code(formatDateTime(atOmanTime(today, 6, 40), 'en', 'short')) },
        { label: { en: 'Delivery due', ar: 'موعد التسليم' }, value: code(formatDateTime(atOmanTime(today, 14, 30), 'en', 'short')) },
        { label: { en: 'Trip', ar: 'الرحلة' }, value: code('TR-2026-00127') },
        { label: { en: 'Freight terms', ar: 'شروط أجرة النقل' }, value: <Bi en="Prepaid by shipper" ar="مدفوعة من الشاحن" /> },
        { label: { en: 'Shipper reference', ar: 'مرجع الشاحن' }, value: code('DO-88214') },
      ]}
      parties={[
        {
          heading: { en: 'Shipper', ar: 'الشاحن' },
          lines: [
            <Bi en="Al Batinah Steel Industries LLC" ar="الباطنة للصناعات الحديدية ش م م" />,
            <Bi en="Phase 4, Sohar Industrial Estate, Sohar" ar="المرحلة الرابعة، المنطقة الصناعية بصحار" />,
            <Bi en="Khalid Al Balushi, +968 9131 0276" ar={`خالد البلوشي، ${LRM}+968 9131 0276`} />,
          ],
        },
        {
          heading: { en: 'Consignee', ar: 'المرسل إليه' },
          lines: [
            <Bi en="Al Hajar Contracting and Trading LLC" ar="الحجر للمقاولات والتجارة ش م م" />,
            <Bi en="Plot 418, Sur Industrial Area, Sur" ar="القطعة 418، المنطقة الصناعية بصور" />,
            <Bi en="Salim Al Alawi, +968 9905 6412" ar={`سالم العلوي، ${LRM}+968 9905 6412`} />,
          ],
        },
      ]}
      notes={{
        en: 'Goods are carried under the company’s standard conditions of carriage. The consignee must check quantity and condition on delivery and record any shortage or damage on this note before signing.',
        ar: 'تُنقل البضاعة وفق شروط النقل المعتمدة لدى الشركة. على المستلم التأكد من الكمية ومن حالة البضاعة عند التسليم، وتدوين أي نقص أو تلف في هذا الإشعار قبل التوقيع.',
      }}
      qr={{ value: trackingUrl, caption: { en: 'Scan to track this shipment', ar: 'امسح الرمز لتتبّع الشحنة' } }}
      signatures={[
        { en: 'Dispatcher', ar: 'مسؤول الإرسال' },
        { en: 'Driver', ar: 'السائق' },
        { en: 'Received by: name, signature, stamp', ar: 'المستلم: الاسم والتوقيع والختم' },
      ]}
    >
      <DocTable
        columns={cargoColumns}
        rows={cargo}
        rowKey={(line) => line.name_en}
        footer={
          <tr>
            <td colSpan={3}>
              <Bi en="Total" ar="الإجمالي" />
            </td>
            <td data-align="end">{count(cargo.reduce((sum, line) => sum + line.qty, 0))}</td>
            <td />
            <td data-align="end">{count(cargo.reduce((sum, line) => sum + line.weightKg, 0))}</td>
          </tr>
        }
      />
      <DocSection heading={{ en: 'Transport details', ar: 'بيانات النقل' }}>
        <DocKeyValues
          columns={4}
          items={[
            { label: { en: 'Truck', ar: 'الشاحنة' }, value: code('7421 HA') },
            { label: { en: 'Trailer', ar: 'المقطورة' }, value: <Bi en="Flatbed 40 ft" ar="مسطحة 40 قدماً" /> },
            { label: { en: 'Driver', ar: 'السائق' }, value: <Bi en="Rashid Al Hinai" ar="راشد الهنائي" /> },
            { label: { en: 'Driver mobile', ar: 'هاتف السائق' }, value: code('+968 9562 2140') },
            { label: { en: 'From', ar: 'من' }, value: <Bi en="Sohar" ar="صحار" /> },
            { label: { en: 'To', ar: 'إلى' }, value: <Bi en="Sur" ar="صور" /> },
            { label: { en: 'Distance', ar: 'المسافة' }, value: <Bi en="465 km" ar="465 كم" /> },
            { label: { en: 'Seal No.', ar: 'رقم الختم' }, value: code('SL-208841') },
          ]}
        />
      </DocSection>
    </DocumentSheet>
  );
}

/* --------------------------- (c) 45-line quotation ------------------------- */

export const QUOTATION_NUMBER = 'QT-2026-00057';

type Product = readonly [name_en: string, name_ar: string, unit: BiText, unitPrice: number, qty: number];

const products: readonly Product[] = [
  ...[8, 10, 12, 16, 20, 25].map(
    (size, index): Product => [
      `Deformed steel bar ${size} mm, grade B500B`,
      `حديد تسليح مضلّع ${size} ملم، درجة B500B`,
      UNIT.ton,
      238 + index * 1.5,
      [2, 3.5, 6, 4.25, 2.5, 1.5][index]!,
    ],
  ),
  ['Hollow concrete block 4 in (100 mm)', 'طابوق خرساني مفرّغ 4 بوصة (100 ملم)', UNIT.piece, 0.115, 1800],
  ['Hollow concrete block 6 in (150 mm)', 'طابوق خرساني مفرّغ 6 بوصة (150 ملم)', UNIT.piece, 0.15, 2400],
  ['Hollow concrete block 8 in (200 mm)', 'طابوق خرساني مفرّغ 8 بوصة (200 ملم)', UNIT.piece, 0.185, 5200],
  ['Solid concrete block 6 in (150 mm)', 'طابوق خرساني مصمت 6 بوصة (150 ملم)', UNIT.piece, 0.21, 900],
  ['Solid concrete block 8 in (200 mm)', 'طابوق خرساني مصمت 8 بوصة (200 ملم)', UNIT.piece, 0.26, 1200],
  ['Thermal insulated block 8 in (200 mm)', 'طابوق عازل حراري 8 بوصة (200 ملم)', UNIT.piece, 0.395, 3600],
  ['Ordinary Portland cement, 50 kg bag', 'إسمنت بورتلاندي عادي، كيس 50 كجم', UNIT.bag, 1.65, 650],
  ['Sulphate-resisting cement, 50 kg bag', 'إسمنت مقاوم للكبريتات، كيس 50 كجم', UNIT.bag, 1.85, 280],
  ['White cement, 50 kg bag', 'إسمنت أبيض، كيس 50 كجم', UNIT.bag, 4.2, 24],
  ['Ready-mix plaster, 40 kg bag', 'لياسة جاهزة، كيس 40 كجم', UNIT.bag, 1.75, 320],
  ['Washed sand', 'رمل مغسول', UNIT.m3, 6.5, 85],
  ['Fine plaster sand', 'رمل لياسة ناعم', UNIT.m3, 7.5, 40],
  ['Crushed aggregate 10 mm', 'كنكري مكسّر 10 ملم', UNIT.m3, 7.25, 60],
  ['Crushed aggregate 20 mm', 'كنكري مكسّر 20 ملم', UNIT.m3, 7, 95],
  ...[
    [20, 0.65, 120],
    [25, 0.9, 160],
    [32, 1.35, 90],
    [50, 2.45, 64],
    [75, 4.8, 36],
    [110, 8.9, 48],
  ].map(
    ([size, price, qty]): Product => [
      `uPVC pressure pipe ${size} mm, 6 m length`,
      `أنبوب ضغط uPVC قطر ${size} ملم، طول 6 م`,
      UNIT.piece,
      price,
      qty,
    ],
  ),
  ['Film-faced shuttering plywood 12 mm, 1.22 × 2.44 m', 'خشب أبلكاش للشدّات 12 ملم، مقاس 1.22 × 2.44 م', UNIT.sheet, 7.8, 140],
  ['Film-faced shuttering plywood 18 mm, 1.22 × 2.44 m', 'خشب أبلكاش للشدّات 18 ملم، مقاس 1.22 × 2.44 م', UNIT.sheet, 10.9, 220],
  ['Timber batten 2 × 4 in, 3.6 m', 'عوارض خشب 2 × 4 بوصة، طول 3.6 م', UNIT.piece, 1.95, 400],
  ['Binding wire 1.25 mm, 25 kg coil', 'سلك رباط 1.25 ملم، لفة 25 كجم', UNIT.coil, 9.5, 18],
  ['Wire nails 2.5 in, 25 kg carton', 'مسامير 2.5 بوصة، كرتون 25 كجم', UNIT.carton, 8.75, 6],
  ['Wire nails 4 in, 25 kg carton', 'مسامير 4 بوصة، كرتون 25 كجم', UNIT.carton, 8.75, 8],
  ['Welded wire mesh A142, 2.4 × 6 m', 'شبك حديد ملحوم A142، مقاس 2.4 × 6 م', UNIT.sheet, 11.4, 75],
  ['Concrete spacers 40 mm, bag of 500', 'كراسي خرسانية 40 ملم، كيس 500 حبة', UNIT.bag, 3.2, 12],
  ['Bitumen waterproofing membrane 4 mm, 10 m roll', 'لفائف عزل مائي بيتوميني 4 ملم، لفة 10 م', UNIT.roll, 12.5, 46],
  ['Bitumen primer, 20 L drum', 'برايمر بيتوميني، برميل 20 لتراً', UNIT.drum, 9.8, 9],
  ['Polyethylene sheet 1000 gauge, 4 × 50 m roll', 'مشمّع بولي إيثيلين 1000 جيج، لفة 4 × 50 م', UNIT.roll, 18.5, 5],
  ['Ceramic floor tile 60 × 60 cm', 'بلاط أرضيات سيراميك 60 × 60 سم', UNIT.m2, 3.45, 380],
  ['Ceramic wall tile 30 × 60 cm', 'بلاط جدران سيراميك 30 × 60 سم', UNIT.m2, 2.95, 210],
  ['Tile adhesive, 25 kg bag', 'لاصق بلاط، كيس 25 كجم', UNIT.bag, 1.9, 150],
  ['Tile grout, 5 kg bag', 'ترويبة بلاط، كيس 5 كجم', UNIT.bag, 1.25, 40],
  ['Gypsum board 12.5 mm, 1.2 × 2.4 m', 'ألواح جبس 12.5 ملم، مقاس 1.2 × 2.4 م', UNIT.sheet, 2.35, 260],
  ['Wall putty, 25 kg bag', 'معجون جدران، كيس 25 كجم', UNIT.bag, 2.4, 70],
  ['Emulsion paint, white, 18 L drum', 'دهان مائي أبيض، برميل 18 لتراً', UNIT.drum, 14.5, 22],
  ['Exterior weather-coat paint, 18 L drum', 'دهان خارجي مقاوم للعوامل الجوية، برميل 18 لتراً', UNIT.drum, 27, 14],
];

const quotationLines: readonly PricedLine[] = products.map(([name_en, name_ar, unit, price, qty]) =>
  glued({ name_en, name_ar, unit, qty, unitPrice: omr(price) }),
);

export function SampleQuotation() {
  const vat = useVat();
  const today = todayISO();
  const totals = computeTotals(
    quotationLines.map((line) => ({ amount: amountOf(line) })),
    { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, discount: omr(250) },
  );
  return (
    <DocumentSheet
      title={{ en: 'Quotation', ar: 'عرض سعر' }}
      number={QUOTATION_NUMBER}
      status={common.draft}
      meta={[
        { label: { en: 'Quotation date', ar: 'تاريخ العرض' }, value: day(today) },
        { label: { en: 'Valid until', ar: 'صالح حتى' }, value: day(addDays(today, 14)) },
        { label: { en: 'Delivery', ar: 'التوريد' }, value: <Bi en="Within 5 working days" ar="خلال 5 أيام عمل" /> },
        { label: { en: 'Payment terms', ar: 'شروط الدفع' }, value: <Bi en="50% advance" ar="50% مقدماً" /> },
        { label: { en: 'Project', ar: 'المشروع' }, value: <Bi en="Villa G+1, Al Sharadi" ar="فيلا بطابقين، الشرادي" /> },
        { label: { en: 'Prepared by', ar: 'أعدّه' }, value: <Bi en="Nasser Al Mukhaini" ar="ناصر المخيني" /> },
      ]}
      parties={[
        {
          heading: { en: 'Quotation for', ar: 'عرض مقدَّم إلى' },
          lines: [
            <Bi en="Al Hajar Contracting and Trading LLC" ar="الحجر للمقاولات والتجارة ش م م" />,
            <Bi en="Plot 418, Sur Industrial Area, Sur" ar="القطعة 418، المنطقة الصناعية بصور" />,
            <Bi en="Attn. Eng. Mazin Al Farsi, +968 9338 5120" ar={`عناية: م. مازن الفارسي، ${LRM}+968 9338 5120`} />,
          ],
        },
      ]}
      totals={<DocTotals totals={totals} />}
      amountInWords={totals.total}
      notes={{
        en: 'Prices are in Omani Rials and include delivery to site in Sur. Quantities are as per your enquiry; steel is invoiced on actual weighbridge weight.\nThis quotation is valid for 14 days and is subject to stock at the time of order.',
        ar: 'الأسعار بالريال العُماني وتشمل التوصيل إلى الموقع في صور. الكميات بحسب طلبكم، ويُحتسب الحديد على الوزن الفعلي بميزان الشاحنات.\nهذا العرض صالح لمدة 14 يوماً ومرهون بتوفّر المخزون عند تأكيد الطلب.',
      }}
      signatures={[
        { en: 'For Darwas Al Hadithah LLC', ar: 'عن درواس الحديثة ش م م' },
        { en: 'Customer acceptance', ar: 'موافقة العميل' },
      ]}
    >
      <DocTable columns={pricedColumns} rows={quotationLines} rowKey={(line) => line.name_en} dense />
    </DocumentSheet>
  );
}

/* --------------------- (d) interim payment certificate --------------------- */

export const IPC_NUMBER = 'IPC-2026-00007';

interface BoqLine {
  name_en: string;
  name_ar: string;
  contract: Baisa;
  previous: Baisa;
  current: Baisa;
}

const boq: readonly BoqLine[] = [
  { name_en: 'Preliminaries and site setup', name_ar: 'الأعمال التمهيدية وتجهيز الموقع', contract: omr(14500), previous: omr(11600), current: omr(1450) },
  { name_en: 'Excavation and earthworks', name_ar: 'أعمال الحفر والردم', contract: omr(18200), previous: omr(18200), current: 0 },
  { name_en: 'Substructure concrete', name_ar: 'خرسانة الأساسات', contract: omr(36400), previous: omr(36400), current: 0 },
  { name_en: 'Superstructure concrete', name_ar: 'خرسانة الهيكل', contract: omr(62800), previous: omr(37680), current: omr(12560) },
  { name_en: 'Blockwork and plaster', name_ar: 'أعمال الطابوق واللياسة', contract: omr(31600), previous: omr(6320), current: omr(9480) },
  { name_en: 'Mechanical, electrical and plumbing', name_ar: 'الأعمال الكهربائية والميكانيكية والصحية', contract: omr(44000), previous: omr(4400), current: omr(6600) },
  { name_en: 'Finishes and external works', name_ar: 'التشطيبات والأعمال الخارجية', contract: omr(41000), previous: 0, current: omr(2050) },
];

const boqColumns: readonly DocTableColumn<BoqLine>[] = [
  { key: 'no', header: { en: 'Item', ar: 'البند' }, cell: (_line, index) => count(index + 1), width: '10mm' },
  { key: 'name', header: { en: 'Description of work', ar: 'وصف الأعمال' }, cell: (line) => <Bi en={line.name_en} ar={line.name_ar} /> },
  { key: 'contract', header: { en: 'Contract value', ar: 'قيمة العقد' }, cell: (line) => figure(line.contract), align: 'end', width: '23mm' },
  { key: 'previous', header: { en: 'Previously certified', ar: 'المعتمد سابقاً' }, cell: (line) => figure(line.previous), align: 'end', width: '23mm' },
  { key: 'current', header: { en: 'This certificate', ar: 'هذه الشهادة' }, cell: (line) => figure(line.current), align: 'end', width: '23mm' },
  { key: 'todate', header: { en: 'Certified to date', ar: 'المعتمد حتى تاريخه' }, cell: (line) => figure(line.previous + line.current), align: 'end', width: '24mm' },
];

export function SampleIpc() {
  const vat = useVat();
  const today = todayISO();
  const periodEnd = endOfMonth(addMonths(today, -1));
  const workDone = sumBy(boq, (line) => line.current);
  const totals = computeTotals([{ amount: workDone }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct });
  const advanceRecovery = Math.round(workDone * 0.1);
  const retention = Math.round(workDone * 0.05);
  const netReceivable = totals.total - advanceRecovery - retention;
  const contractValue = sumBy(boq, (line) => line.contract);
  const previous = sumBy(boq, (line) => line.previous);
  return (
    <DocumentSheet
      title={{ en: 'Interim payment certificate', ar: 'شهادة دفع مرحلية' }}
      number={IPC_NUMBER}
      meta={[
        { label: { en: 'Certificate date', ar: 'تاريخ الشهادة' }, value: day(today) },
        { label: { en: 'Work done up to', ar: 'الأعمال المنجزة حتى' }, value: day(periodEnd) },
        { label: { en: 'Contract No.', ar: 'رقم العقد' }, value: code('DC/CON/2026/014') },
        { label: { en: 'Contract value (OMR)', ar: 'قيمة العقد (ر.ع.)' }, value: figure(contractValue) },
      ]}
      parties={[
        {
          heading: { en: 'Employer', ar: 'صاحب العمل' },
          lines: [
            <Bi en="Al Sharqiyah Real Estate Development LLC" ar="الشرقية للتطوير العقاري ش م م" />,
            <Bi en="Al Sahel Street, Sur" ar="شارع الساحل، صور" />,
            <Bi en="C.R. No. 1302291" ar="س.ت 1302291" />,
          ],
        },
        {
          heading: { en: 'Project', ar: 'المشروع' },
          lines: [
            <Bi en="Commercial building, ground + 2 floors" ar="مبنى تجاري من أرضي وطابقين" />,
            <Bi en="Plot 418, Sur Al Balad, Sur" ar="القطعة 418، صور البلد، صور" />,
            <Bi en="Consultant: Qalhat Engineering Consultancy" ar="الاستشاري: قلهات للاستشارات الهندسية" />,
          ],
        },
      ]}
      totals={
        <DocTotals
          totals={totals}
          totalLabel={{ en: 'Gross certified (OMR)', ar: 'إجمالي المعتمد (ر.ع.)' }}
          extraRows={[
            { label: { en: 'Advance recovery (10%)', ar: 'استرداد الدفعة المقدمة (10%)' }, value: advanceRecovery, negative: true },
            { label: { en: 'Retention (5%)', ar: 'محتجزات الضمان (5%)' }, value: retention, negative: true },
            { label: { en: 'Net receivable (OMR)', ar: 'صافي المستحق (ر.ع.)' }, value: netReceivable, emphasis: true },
          ]}
        />
      }
      amountInWords={netReceivable}
      notes={{
        en: 'Retention is released in two halves: on practical completion and at the end of the 12-month defects liability period.\nPayment is due within 30 days of the employer’s approval of this certificate.',
        ar: 'تُصرف المحتجزات على دفعتين متساويتين: عند الاستلام الابتدائي، وعند انتهاء فترة ضمان العيوب البالغة 12 شهراً.\nيستحق السداد خلال 30 يوماً من اعتماد صاحب العمل لهذه الشهادة.',
      }}
      signatures={[
        { en: 'Prepared by: quantity surveyor', ar: 'أعدّها: مهندس الكميات' },
        { en: 'Checked by: project manager', ar: 'راجعها: مدير المشروع' },
        { en: 'Approved by: employer’s representative', ar: 'اعتمدها: ممثل صاحب العمل' },
      ]}
    >
      <DocTable
        columns={boqColumns}
        rows={boq}
        rowKey={(line) => line.name_en}
        footer={
          <tr>
            <td colSpan={2}>
              <Bi en="Total" ar="الإجمالي" />
            </td>
            <td data-align="end">{figure(contractValue)}</td>
            <td data-align="end">{figure(previous)}</td>
            <td data-align="end">{figure(workDone)}</td>
            <td data-align="end">{figure(previous + workDone)}</td>
          </tr>
        }
      />
    </DocumentSheet>
  );
}

/* --------------------------- (e) café thermal receipt ---------------------- */

export const RECEIPT_NUMBER = 'RC-2026-04817';

interface OrderLine {
  name_en: string;
  name_ar: string;
  qty: number;
  unitPrice: Baisa;
  modifiers?: readonly { name_en: string; name_ar: string; price?: Baisa }[];
  note?: string;
}

const order: readonly OrderLine[] = [
  {
    name_en: 'Karak tea',
    name_ar: 'شاي كرك',
    qty: 2,
    unitPrice: omr(0.3),
    modifiers: [{ name_en: 'Extra cardamom', name_ar: 'هيل إضافي', price: omr(0.05) }],
  },
  {
    name_en: 'Saffron latte',
    name_ar: 'لاتيه بالزعفران',
    qty: 1,
    unitPrice: omr(1.8),
    modifiers: [
      { name_en: 'Oat milk', name_ar: 'حليب الشوفان', price: omr(0.3) },
      { name_en: 'Extra shot', name_ar: 'جرعة إسبريسو إضافية', price: omr(0.2) },
    ],
    note: 'سكر خفيف',
  },
  {
    name_en: 'Chicken shawarma plate',
    name_ar: 'صحن شاورما دجاج',
    qty: 1,
    unitPrice: omr(2.4),
    modifiers: [{ name_en: 'Extra garlic sauce', name_ar: 'ثومية إضافية' }],
  },
  { name_en: 'Omani halwa with qahwa', name_ar: 'حلوى عُمانية مع القهوة', qty: 1, unitPrice: omr(1.5) },
  { name_en: 'Luqaimat with date syrup', name_ar: 'لقيمات بدبس التمر', qty: 1, unitPrice: omr(1.2), note: 'No sesame' },
  { name_en: 'Mineral water 500 ml', name_ar: 'مياه معدنية 500 مل', qty: 2, unitPrice: omr(0.2) },
];

const receiptLines: readonly ThermalReceiptLine[] = order.map((line) => ({
  ...line,
  total: lineTotal(line.unitPrice + sumBy(line.modifiers ?? [], (modifier) => modifier.price ?? 0), line.qty),
}));

export function SampleReceipt() {
  const vat = useVat();
  const totals = computeTotals(
    receiptLines.map((line) => ({ amount: line.total })),
    { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, discount: omr(0.5), pricesIncludeVat: vat.menuPricesIncludeVat },
  );
  const card = omr(5);
  const cash = omr(5);
  return (
    <ThermalReceipt
      branchId={MUSCAT_BRANCH_ID}
      number={RECEIPT_NUMBER}
      dateTime={atOmanTime(todayISO(), 13, 42)}
      cashier="Maryam"
      meta={[
        { label: { en: 'Order', ar: 'الطلب' }, value: <Bi en="Dine-in" ar="محلي" className="bi--inline" /> },
        { label: { en: 'Table', ar: 'الطاولة' }, value: code('7') },
        { label: { en: 'Guests', ar: 'الضيوف' }, value: code('3') },
      ]}
      lines={receiptLines}
      totals={totals}
      tenders={[
        { label: common.card, amount: card },
        { label: common.cash, amount: cash },
      ]}
      change={card + cash - totals.total}
      pricesIncludeVat={vat.menuPricesIncludeVat}
      qr={`Darwas Al Hadithah LLC|TIN 1367238|${RECEIPT_NUMBER}|Total OMR ${formatAmount(totals.total)}|VAT OMR ${formatAmount(totals.vat)}`}
    />
  );
}

/* ------------------------------ (f) shift Z-report ------------------------- */

export const ZREPORT_NUMBER = 'Z-2026-00231';

export function SampleZReport() {
  const vat = useVat();
  const today = todayISO();
  const gross = omr(412.35);
  const discounts = omr(18.6);
  const totals = computeTotals([{ amount: gross }], {
    vatEnabled: vat.vatEnabled,
    ratePct: vat.ratePct,
    discount: discounts,
    pricesIncludeVat: true,
  });
  const cashSales = omr(171.25);
  const cardSales = totals.total - cashSales;
  const float = omr(50);
  const drops = omr(120);
  const expected = float + cashSales - drops;
  const counted = expected - omr(0.35);
  return (
    <ThermalReport
      branchId={MUSCAT_BRANCH_ID}
      title={{ en: 'Shift Z-report', ar: 'تقرير إغلاق الوردية' }}
      meta={[
        { label: { en: 'Report', ar: 'التقرير' }, value: code(ZREPORT_NUMBER) },
        { label: { en: 'Opened', ar: 'الفتح' }, value: code(formatDateTime(atOmanTime(today, 7, 0), 'en', 'short')) },
        { label: { en: 'Closed', ar: 'الإغلاق' }, value: code(formatDateTime(atOmanTime(today, 15, 4), 'en', 'short')) },
        { label: { en: 'Cashier', ar: 'الكاشير' }, value: 'Maryam' },
        { label: { en: 'Terminal', ar: 'نقطة البيع' }, value: code('POS-02') },
      ]}
      sections={[
        {
          heading: { en: 'Sales', ar: 'المبيعات' },
          rows: [
            { label: { en: 'Gross sales', ar: 'إجمالي المبيعات' }, value: figure(gross) },
            { label: { en: 'Discounts', ar: 'الخصومات' }, value: figure(-discounts) },
            { label: { en: 'Net sales excl. VAT', ar: 'صافي المبيعات قبل الضريبة' }, value: figure(totals.taxable) },
            {
              label: { en: `VAT ${formatNumber(totals.ratePct, { maxDecimals: 2 })}%`, ar: `ضريبة القيمة المضافة ${formatNumber(totals.ratePct, { maxDecimals: 2 })}%` },
              value: figure(totals.vat),
            },
            { label: { en: 'Total collected', ar: 'إجمالي المتحصلات' }, value: figure(totals.total), emphasis: true },
          ],
        },
        {
          heading: { en: 'Payments', ar: 'طرق الدفع' },
          rows: [
            { label: common.cash, value: figure(cashSales) },
            { label: common.card, value: figure(cardSales) },
          ],
        },
        {
          heading: { en: 'Orders', ar: 'الطلبات' },
          rows: [
            { label: { en: 'Receipts issued', ar: 'الإيصالات الصادرة' }, value: count(96) },
            { label: { en: 'Voided receipts', ar: 'الإيصالات الملغاة' }, value: count(2) },
            { label: { en: 'Average receipt', ar: 'متوسط الإيصال' }, value: figure(Math.round(totals.total / 96)) },
          ],
        },
        {
          heading: { en: 'Cash drawer', ar: 'درج النقد' },
          rows: [
            { label: { en: 'Opening float', ar: 'رصيد الافتتاح' }, value: figure(float) },
            { label: { en: 'Cash sales', ar: 'المبيعات النقدية' }, value: figure(cashSales) },
            { label: { en: 'Cash drops', ar: 'الإيداعات من الدرج' }, value: figure(-drops) },
            { label: { en: 'Expected cash', ar: 'النقد المتوقع' }, value: figure(expected) },
            { label: { en: 'Counted cash', ar: 'النقد المعدود' }, value: figure(counted) },
            { label: { en: 'Difference', ar: 'الفرق' }, value: figure(counted - expected), emphasis: true },
          ],
        },
      ]}
      footer={{ en: 'End of report', ar: 'نهاية التقرير' }}
    />
  );
}
