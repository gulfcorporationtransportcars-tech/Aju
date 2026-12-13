/** Seed master data — customers, suppliers, subcontractors and the equipment register. */
import type {
  CustomerType,
  EquipmentOwnership,
  EquipmentType,
  PriceTier,
  SkuCategory,
} from '../types';

export interface SeedCustomer {
  key: string;
  name_en: string;
  name_ar: string;
  type: CustomerType;
  priceTier: PriceTier;
  /** OMR */
  creditLimit: number;
  paymentTermsDays: number;
  phone: string;
  contactName?: string;
  contactName_ar?: string;
  cr?: string;
  vatin?: string;
  address_en: string;
  address_ar: string;
}

export const SEED_CUSTOMERS: readonly SeedCustomer[] = [
  {
    key: 'sharqiyah',
    name_en: 'Al Sharqiyah Contracting LLC',
    name_ar: 'شركة الشرقية للمقاولات ش.م.م',
    type: 'credit',
    priceTier: 'wholesale',
    creditLimit: 35000,
    paymentTermsDays: 30,
    phone: '+968 2554 1180',
    contactName: 'Hamad Al Sinani',
    contactName_ar: 'حمد السناني',
    cr: '1184532',
    vatin: 'OM1100045871',
    address_en: 'Industrial Area, Sur, South Al Sharqiyah',
    address_ar: 'المنطقة الصناعية، صور، جنوب الشرقية',
  },
  {
    key: 'jaalan',
    name_en: 'Jaalan Construction Est.',
    name_ar: 'مؤسسة جعلان للإنشاءات',
    type: 'credit',
    priceTier: 'wholesale',
    creditLimit: 18000,
    paymentTermsDays: 30,
    phone: '+968 9921 4476',
    contactName: 'Mubarak Al Jaalani',
    contactName_ar: 'مبارك الجعلاني',
    cr: '1297440',
    vatin: 'OM1100078214',
    address_en: 'Main Road, Jalan Bani Bu Ali, South Al Sharqiyah',
    address_ar: 'الشارع العام، جعلان بني بو علي، جنوب الشرقية',
  },
  {
    key: 'rasalhadd',
    name_en: 'Ras Al Hadd Development Co. LLC',
    name_ar: 'شركة رأس الحد للتعمير ش.م.م',
    type: 'credit',
    priceTier: 'wholesale',
    creditLimit: 28000,
    paymentTermsDays: 45,
    phone: '+968 2556 8032',
    contactName: 'Eng. Talal Al Mukhaini',
    contactName_ar: 'م. طلال المخيني',
    cr: '1310962',
    vatin: 'OM1100091533',
    address_en: 'Ras Al Hadd Road, Sur, South Al Sharqiyah',
    address_ar: 'طريق رأس الحد، صور، جنوب الشرقية',
  },
  {
    key: 'bilad',
    name_en: 'Bilad Sur Building Materials Est.',
    name_ar: 'مؤسسة بلاد صور لمواد البناء',
    type: 'credit',
    priceTier: 'wholesale',
    creditLimit: 9000,
    paymentTermsDays: 30,
    phone: '+968 9533 2418',
    contactName: 'Ali Al Alawi',
    contactName_ar: 'علي العلوي',
    cr: '1162205',
    address_en: 'Bilad Sur, Sur, South Al Sharqiyah',
    address_ar: 'بلاد صور، صور، جنوب الشرقية',
  },
  {
    key: 'qalhat',
    name_en: 'Qalhat Contracting & Services LLC',
    name_ar: 'شركة قلهات للمقاولات والخدمات ش.م.م',
    type: 'credit',
    priceTier: 'wholesale',
    creditLimit: 20000,
    paymentTermsDays: 60,
    phone: '+968 2557 3349',
    contactName: 'Salim Al Hashmi',
    contactName_ar: 'سالم الهاشمي',
    cr: '1225871',
    vatin: 'OM1100063390',
    address_en: 'Qalhat, Sur, South Al Sharqiyah',
    address_ar: 'قلهات، صور، جنوب الشرقية',
  },
  {
    key: 'ashkharah',
    name_en: 'Al Ashkharah Trading Est.',
    name_ar: 'مؤسسة الأشخرة للتجارة',
    type: 'credit',
    priceTier: 'wholesale',
    creditLimit: 7500,
    paymentTermsDays: 15,
    phone: '+968 9287 6614',
    contactName: 'Rashid Al Ghunaimi',
    contactName_ar: 'راشد الغنيمي',
    cr: '1348017',
    address_en: 'Al Ashkharah, Jalan Bani Bu Ali, South Al Sharqiyah',
    address_ar: 'الأشخرة، جعلان بني بو علي، جنوب الشرقية',
  },
  {
    key: 'wadi',
    name_en: 'Wadi Bani Khalid Contracting',
    name_ar: 'مقاولات وادي بني خالد',
    type: 'credit',
    priceTier: 'wholesale',
    creditLimit: 12000,
    paymentTermsDays: 30,
    phone: '+968 9445 7390',
    contactName: 'Khalfan Al Saadi',
    contactName_ar: 'خلفان السعدي',
    cr: '1273658',
    address_en: 'Wadi Bani Khalid, North Al Sharqiyah',
    address_ar: 'وادي بني خالد، شمال الشرقية',
  },
  {
    key: 'hamood',
    name_en: 'Hamood bin Nasser Al Araimi',
    name_ar: 'حمود بن ناصر العريمي',
    type: 'cash',
    priceTier: 'retail',
    creditLimit: 0,
    paymentTermsDays: 0,
    phone: '+968 9917 2254',
    address_en: 'Al Aijah, Sur',
    address_ar: 'العيجة، صور',
  },
  {
    key: 'saif',
    name_en: 'Saif bin Rashid Al Ghailani',
    name_ar: 'سيف بن راشد الغيلاني',
    type: 'cash',
    priceTier: 'retail',
    creditLimit: 0,
    paymentTermsDays: 0,
    phone: '+968 9236 8841',
    address_en: 'Sukaikrah, Sur',
    address_ar: 'سكيكرة، صور',
  },
  {
    key: 'carpentry',
    name_en: 'Al Noor Carpentry Workshop',
    name_ar: 'ورشة النور للنجارة',
    type: 'cash',
    priceTier: 'retail',
    creditLimit: 0,
    paymentTermsDays: 0,
    phone: '+968 9650 3127',
    cr: '1391146',
    address_en: 'Industrial Area, Sur',
    address_ar: 'المنطقة الصناعية، صور',
  },
  {
    key: 'tiwi',
    name_en: 'Tiwi Sanitary & Electrical Shop',
    name_ar: 'محل طيوي للأدوات الصحية والكهربائية',
    type: 'cash',
    priceTier: 'wholesale',
    creditLimit: 0,
    paymentTermsDays: 0,
    phone: '+968 9781 4409',
    cr: '1402783',
    address_en: 'Tiwi, Sur, South Al Sharqiyah',
    address_ar: 'طيوي، صور، جنوب الشرقية',
  },
];

export interface SeedSupplier {
  key: string;
  name_en: string;
  name_ar: string;
  phone: string;
  email: string;
  contactName: string;
  contactName_ar: string;
  cr: string;
  vatin: string;
  paymentTermsDays: number;
  leadTimeDays: number;
  categories: SkuCategory[];
  address_en: string;
  address_ar: string;
}

export const SEED_SUPPLIERS: readonly SeedSupplier[] = [
  {
    key: 'waha',
    name_en: 'Al Waha Cement Distribution Est.',
    name_ar: 'مؤسسة الواحة لتوزيع الأسمنت',
    phone: '+968 2444 6120',
    email: 'orders@alwaha-cement.example',
    contactName: 'Younis Al Busaidi',
    contactName_ar: 'يونس البوسعيدي',
    cr: '1056234',
    vatin: 'OM1100012046',
    paymentTermsDays: 30,
    leadTimeDays: 2,
    categories: ['cement'],
    address_en: 'Rusayl Industrial Estate, Al Seeb, Muscat',
    address_ar: 'منطقة الرسيل الصناعية، السيب، مسقط',
  },
  {
    key: 'sohar',
    name_en: 'Sohar Iron & Steel Trading LLC',
    name_ar: 'شركة صحار لتجارة الحديد والصلب ش.م.م',
    phone: '+968 2675 2284',
    email: 'sales@sohar-steel.example',
    contactName: 'Majid Al Shibli',
    contactName_ar: 'ماجد الشبلي',
    cr: '1098871',
    vatin: 'OM1100020915',
    paymentTermsDays: 45,
    leadTimeDays: 5,
    categories: ['steel'],
    address_en: 'Sohar Industrial Estate, North Al Batinah',
    address_ar: 'منطقة صحار الصناعية، شمال الباطنة',
  },
  {
    key: 'barka',
    name_en: 'Barka Steel & Building Supplies Co.',
    name_ar: 'شركة بركاء للحديد ومستلزمات البناء',
    phone: '+968 2688 4471',
    email: 'trade@barka-supplies.example',
    contactName: 'Sultan Al Maawali',
    contactName_ar: 'سلطان المعولي',
    cr: '1137502',
    vatin: 'OM1100034478',
    paymentTermsDays: 30,
    leadTimeDays: 3,
    categories: ['steel', 'cement', 'timber'],
    address_en: 'Barka, South Al Batinah',
    address_ar: 'بركاء، جنوب الباطنة',
  },
  {
    key: 'surblocks',
    name_en: 'Sur Blocks & Interlock Factory',
    name_ar: 'مصنع صور للطابوق والإنترلوك',
    phone: '+968 2554 7702',
    email: 'factory@surblocks.example',
    contactName: 'Juma Al Araimi',
    contactName_ar: 'جمعة العريمي',
    cr: '1074415',
    vatin: 'OM1100015822',
    paymentTermsDays: 15,
    leadTimeDays: 1,
    categories: ['blocks', 'aggregates'],
    address_en: 'Industrial Area, Sur, South Al Sharqiyah',
    address_ar: 'المنطقة الصناعية، صور، جنوب الشرقية',
  },
  {
    key: 'crushers',
    name_en: 'South Sharqiyah Crushers LLC',
    name_ar: 'كسارات جنوب الشرقية ش.م.م',
    phone: '+968 9934 5108',
    email: 'dispatch@ss-crushers.example',
    contactName: 'Hilal Al Rawahi',
    contactName_ar: 'هلال الرواحي',
    cr: '1201963',
    vatin: 'OM1100057301',
    paymentTermsDays: 15,
    leadTimeDays: 1,
    categories: ['aggregates', 'blocks'],
    address_en: 'Al Kamil Wal Wafi, South Al Sharqiyah',
    address_ar: 'الكامل والوافي، جنوب الشرقية',
  },
  {
    key: 'muttrah',
    name_en: 'Muttrah Sanitary & Electrical Co. LLC',
    name_ar: 'شركة مطرح للأدوات الصحية والكهربائية ش.م.م',
    phone: '+968 2471 3365',
    email: 'wholesale@muttrah-se.example',
    contactName: 'Anwar Al Lawati',
    contactName_ar: 'أنور اللواتي',
    cr: '1012907',
    vatin: 'OM1100008153',
    paymentTermsDays: 30,
    leadTimeDays: 3,
    categories: ['plumbing', 'electrical'],
    address_en: 'Honda Road, Ruwi, Muscat',
    address_ar: 'شارع هوندا، روي، مسقط',
  },
  {
    key: 'ruwi',
    name_en: 'Ruwi Timber & Hardware Est.',
    name_ar: 'مؤسسة روي للأخشاب والعدد',
    phone: '+968 2478 9940',
    email: 'sales@ruwi-timber.example',
    contactName: 'Faisal Al Zadjali',
    contactName_ar: 'فيصل الزدجالي',
    cr: '1044680',
    vatin: 'OM1100010774',
    paymentTermsDays: 30,
    leadTimeDays: 4,
    categories: ['timber', 'hardware', 'paints'],
    address_en: 'Wadi Kabir, Muscat',
    address_ar: 'الوادي الكبير، مسقط',
  },
  {
    key: 'nizwa',
    name_en: 'Nizwa Paints & Tools Est.',
    name_ar: 'مؤسسة نزوى للدهانات والعدد',
    phone: '+968 2541 0276',
    email: 'orders@nizwa-paints.example',
    contactName: 'Badr Al Kindi',
    contactName_ar: 'بدر الكندي',
    cr: '1159328',
    vatin: 'OM1100041690',
    paymentTermsDays: 15,
    leadTimeDays: 3,
    categories: ['paints', 'hardware', 'plumbing', 'electrical'],
    address_en: 'Firq Industrial Area, Nizwa, Ad Dakhiliyah',
    address_ar: 'منطقة فرق الصناعية، نزوى، الداخلية',
  },
];

export interface SeedSubcontractor {
  key: string;
  name_en: string;
  name_ar: string;
  trade_en: string;
  trade_ar: string;
  phone: string;
  contactName: string;
  contactName_ar: string;
  cr: string;
  vatRegistered: boolean;
}

export const SEED_SUBCONTRACTORS: readonly SeedSubcontractor[] = [
  {
    key: 'aluminium',
    name_en: 'Gulf Coast Aluminium & Glass Est.',
    name_ar: 'مؤسسة ساحل الخليج للألمنيوم والزجاج',
    trade_en: 'Aluminium windows, doors and glazing',
    trade_ar: 'نوافذ وأبواب الألمنيوم والزجاج',
    phone: '+968 9912 6630',
    contactName: 'Nabil Al Farsi',
    contactName_ar: 'نبيل الفارسي',
    cr: '1266019',
    vatRegistered: true,
  },
  {
    key: 'electrical',
    name_en: 'Al Burj Electrical Works',
    name_ar: 'البرج للأعمال الكهربائية',
    trade_en: 'Electrical installation (labour only)',
    trade_ar: 'التمديدات الكهربائية (مصنعية فقط)',
    phone: '+968 9530 8172',
    contactName: 'Shabbir Ahmed',
    contactName_ar: 'شبير أحمد',
    cr: '1318854',
    vatRegistered: false,
  },
  {
    key: 'waterproofing',
    name_en: 'Sur Waterproofing & Insulation LLC',
    name_ar: 'شركة صور للعزل المائي والحراري ش.م.م',
    trade_en: 'Waterproofing, anti-termite treatment and insulation',
    trade_ar: 'العزل المائي ومكافحة النمل الأبيض والعزل الحراري',
    phone: '+968 2554 9218',
    contactName: 'Said Al Mukhaini',
    contactName_ar: 'سعيد المخيني',
    cr: '1190476',
    vatRegistered: true,
  },
  {
    key: 'gypsum',
    name_en: 'Al Ibdaa Gypsum & Decor Est.',
    name_ar: 'مؤسسة الإبداع للجبس والديكور',
    trade_en: 'Gypsum board ceilings and partitions',
    trade_ar: 'الأسقف والقواطع الجبسية',
    phone: '+968 9745 3081',
    contactName: 'Yasser Al Balushi',
    contactName_ar: 'ياسر البلوشي',
    cr: '1377264',
    vatRegistered: false,
  },
  {
    key: 'shoring',
    name_en: 'Oman Foundations & Shoring Co. LLC',
    name_ar: 'الشركة العُمانية للأساسات وسند الحفريات ش.م.م',
    trade_en: 'Excavation shoring and dewatering',
    trade_ar: 'سند جوانب الحفر ونزح المياه',
    phone: '+968 2459 7083',
    contactName: 'Eng. Waleed Al Habsi',
    contactName_ar: 'م. وليد الحبسي',
    cr: '1083312',
    vatRegistered: true,
  },
  {
    key: 'mep',
    name_en: 'Al Jazeera MEP Contracting LLC',
    name_ar: 'الجزيرة للمقاولات الكهروميكانيكية ش.م.م',
    trade_en: 'Mechanical, electrical and plumbing works',
    trade_ar: 'الأعمال الكهروميكانيكية والصحية',
    phone: '+968 2449 5527',
    contactName: 'Eng. Khalid Al Rashdi',
    contactName_ar: 'م. خالد الراشدي',
    cr: '1145790',
    vatRegistered: true,
  },
];

export interface SeedEquipment {
  code: string;
  name_en: string;
  name_ar: string;
  type: EquipmentType;
  ownership: EquipmentOwnership;
  /** OMR per day */
  dailyRate: number;
  plate?: string;
  rentedFrom?: string;
}

export const SEED_EQUIPMENT: readonly SeedEquipment[] = [
  { code: 'EQ-01', name_en: 'Hydraulic excavator, 20 t', name_ar: 'حفّارة هيدروليكية 20 طناً', type: 'excavator', ownership: 'owned', dailyRate: 85, plate: '4471 HY' },
  { code: 'EQ-02', name_en: 'Backhoe loader', name_ar: 'حفّارة محمِّلة (باك هو)', type: 'loader', ownership: 'owned', dailyRate: 45, plate: '9120 BR' },
  { code: 'EQ-03', name_en: 'Diesel concrete mixer, 350 L', name_ar: 'خلاطة خرسانة ديزل 350 لتراً', type: 'mixer', ownership: 'owned', dailyRate: 6, plate: 'CM-350-07' },
  { code: 'EQ-04', name_en: 'Diesel concrete mixer, 500 L', name_ar: 'خلاطة خرسانة ديزل 500 لتر', type: 'mixer', ownership: 'owned', dailyRate: 8, plate: 'CM-500-02' },
  { code: 'EQ-05', name_en: 'Mobile tower light', name_ar: 'برج إنارة متنقل', type: 'lighting', ownership: 'owned', dailyRate: 5, plate: 'TL-11' },
  { code: 'EQ-06', name_en: 'Plate compactor', name_ar: 'دكّاكة تربة (هزّاز أرضي)', type: 'compactor', ownership: 'owned', dailyRate: 4.5, plate: 'PC-05' },
  { code: 'EQ-07', name_en: 'Scaffolding set A (200 frames)', name_ar: 'طقم سقالات أ (200 إطار)', type: 'scaffolding', ownership: 'owned', dailyRate: 12 },
  { code: 'EQ-08', name_en: 'Scaffolding set B (350 frames)', name_ar: 'طقم سقالات ب (350 إطاراً)', type: 'scaffolding', ownership: 'owned', dailyRate: 20 },
  { code: 'EQ-09', name_en: 'Pickup truck 4×4', name_ar: 'شاحنة بيك أب دفع رباعي', type: 'vehicle', ownership: 'owned', dailyRate: 9, plate: '6638 DW' },
  { code: 'EQ-10', name_en: 'Water tanker, 5000 gallons', name_ar: 'صهريج مياه 5000 جالون', type: 'vehicle', ownership: 'owned', dailyRate: 18, plate: '2207 MK' },
  { code: 'EQ-11', name_en: 'Mobile crane, 25 t', name_ar: 'رافعة متحركة 25 طناً', type: 'crane', ownership: 'rented', dailyRate: 120, plate: '8815 RA', rentedFrom: 'Al Sharqiyah Heavy Equipment Rental' },
  { code: 'EQ-12', name_en: 'Truck-mounted concrete pump, 36 m', name_ar: 'مضخة خرسانة محمولة 36 م', type: 'pump', ownership: 'rented', dailyRate: 95, plate: '5540 PM', rentedFrom: 'Al Sharqiyah Heavy Equipment Rental' },
  { code: 'EQ-13', name_en: 'Rebar cutting and bending machine', name_ar: 'ماكينة قص وثني حديد التسليح', type: 'other', ownership: 'owned', dailyRate: 7, plate: 'BB-03' },
];
