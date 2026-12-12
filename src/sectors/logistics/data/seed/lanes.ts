/**
 * Seed reference data for trips, fuel and workshop history: the shipper and
 * consignee sites, the cargo each lane carries, the lanes themselves, fuel
 * stations, POD receivers and the job cards of the last two months.
 */
import type { Baisa } from '@/core/types';
import { omr } from '@/core/money';
import type { CargoType, MaintenanceType, PackageUnit, Party } from '../types';

const party = (name_ar: string, name_en: string, phone: string, address_ar: string, address_en: string): Party => ({
  name_ar,
  name_en,
  phone,
  address_ar,
  address_en,
});

export const SITES = {
  surFisheries: party(
    'شركة صور للأسماك والمنتجات البحرية ش.م.م',
    'Sur Fisheries & Marine Products LLC',
    '+968 2554 1870',
    'مخازن التبريد، ميناء الصيد البحري، صور',
    'Cold stores, fishing harbour, Sur',
  ),
  muscatFishMarket: party(
    'مؤسسة الموج للأسماك المجمدة',
    'Al Mouj Frozen Fish Est.',
    '+968 9921 4406',
    'السوق المركزي للأسماك، الموالح، السيب',
    'Central fish market, Al Mawaleh, Seeb',
  ),
  soharColdExport: party(
    'الخليج للتخزين المبرد والتصدير',
    'Gulf Cold Storage & Export',
    '+968 2685 3307',
    'رصيف الحاويات، ميناء صحار',
    'Container terminal, Sohar Port',
  ),
  ibraFishMarket: party(
    'أسواق إبراء للأسماك الطازجة والمجمدة',
    'Ibra Fresh & Frozen Fish Market',
    '+968 9278 5510',
    'سوق إبراء المركزي، إبراء',
    'Ibra central souq, Ibra',
  ),
  sharqiyahCement: party(
    'مصنع الشرقية للإسمنت ش.م.ع.م',
    'Al Sharqiyah Cement Factory SAOC',
    '+968 2556 3300',
    'بوابة التحميل، المنطقة الصناعية بصور',
    'Loading gate, Sur Industrial Estate',
  ),
  cementDepotMuscat: party(
    'مستودع الشرقية للإسمنت، المعبيلة',
    'Al Sharqiyah Cement depot, Al Maabilah',
    '+968 2445 9021',
    'المعبيلة الصناعية، السيب، مسقط',
    'Al Maabilah Industrial Area, Seeb, Muscat',
  ),
  cementDepotIbra: party(
    'مستودع الشرقية للإسمنت، إبراء',
    'Al Sharqiyah Cement depot, Ibra',
    '+968 2557 0164',
    'المنطقة الصناعية، إبراء',
    'Industrial area, Ibra',
  ),
  batinahSteel: party(
    'الباطنة لحديد التسليح ش.م.م',
    'Al Batinah Steel Rebar LLC',
    '+968 2675 4120',
    'ساحة التحميل، المنطقة الحرة بصحار',
    'Loading yard, Sohar Freezone',
  ),
  khuwairContracting: party(
    'شركة الخوير للمقاولات والإنشاءات',
    'Al Khuwair Contracting & Construction Co.',
    '+968 9345 7718',
    'موقع المشروع، غلا الصناعية، مسقط',
    'Project site, Ghala Industrial Area, Muscat',
  ),
  rasAlHaddContracting: party(
    'مؤسسة رأس الحد للمقاولات',
    'Ras Al Hadd Contracting Est.',
    '+968 9902 6143',
    'موقع المشروع، حي الشريعة، صور',
    'Project site, Al Sharia district, Sur',
  ),
  hattaBuilding: party(
    'حتا لتجارة مواد البناء',
    'Hatta Building Materials Trading',
    '+971 4 852 1930',
    'التسليم عند منفذ الوجاجة الحدودي',
    'Handover at Al Wajajah border post',
  ),
  fujairahSteel: party(
    'الفجيرة للحديد والمعادن',
    'Fujairah Steel & Metals',
    '+971 9 222 7405',
    'التسليم عند منفذ خطمة ملاحة الحدودي',
    'Handover at Khatmat Malaha border post',
  ),
  ahsaBuilding: party(
    'مؤسسة الأحساء لمواد البناء',
    'Al Ahsa Building Materials Est.',
    '+966 13 582 6617',
    'التسليم عند منفذ الربع الخالي الحدودي',
    "Handover at Rub' al Khali border post",
  ),
  nakheelFood: party(
    'مؤسسة النخيل لتوزيع المواد الغذائية',
    'Al Nakheel Foodstuff Distribution Est.',
    '+968 2444 6072',
    'المستودع الرئيسي، الرسيل الصناعية، مسقط',
    'Main warehouse, Rusayl Industrial Estate, Muscat',
  ),
  nizwaHypermarket: party(
    'هايبر ماركت الداخلية',
    'Ad Dakhiliyah Hypermarket',
    '+968 2541 2286',
    'فرق، نزوى',
    'Firq, Nizwa',
  ),
  surShoppingCentre: party(
    'مركز الشرقية للتسوق',
    'Al Sharqiyah Shopping Centre',
    '+968 2554 7392',
    'شارع الكورنيش، صور',
    'Corniche Road, Sur',
  ),
  muscatPipes: party(
    'شركة مسقط للأنابيب والمعدات',
    'Muscat Pipes & Equipment Co.',
    '+968 2444 1853',
    'ساحة الأنابيب، الرسيل الصناعية، مسقط',
    'Pipe yard, Rusayl Industrial Estate, Muscat',
  ),
  wustaOilfield: party(
    'الوسطى لإمدادات حقول النفط ش.م.م',
    'Al Wusta Oilfield Supplies LLC',
    '+968 2542 7715',
    'ساحة التخزين، المنطقة الاقتصادية الخاصة بالدقم',
    'Storage yard, Special Economic Zone at Duqm',
  ),
  duqmPetroleum: party(
    'شركة الدقم للخدمات النفطية',
    'Duqm Petroleum Services Co.',
    '+968 2542 9940',
    'بوابة المقاولين، المنطقة الاقتصادية الخاصة بالدقم',
    'Contractors gate, Special Economic Zone at Duqm',
  ),
  darAlEmara: party(
    'دار العمارة لمواد البناء ش.م.م',
    'Dar Al Emara Building Materials LLC',
    '+968 2450 8834',
    'المستودع المركزي، غلا الصناعية، مسقط',
    'Central warehouse, Ghala Industrial Area, Muscat',
  ),
  darAlEmaraSohar: party(
    'معرض دار العمارة، صحار',
    'Dar Al Emara showroom, Sohar',
    '+968 2684 0552',
    'شارع الميناء، المنطقة الحرة بصحار',
    'Port Road, Sohar Freezone',
  ),
  binAlawiBuilding: party(
    'محلات بن علوي لمواد البناء',
    'Bin Alawi Building Materials',
    '+968 9216 8804',
    'صور الصناعية، صور',
    'Sur Industrial Area, Sur',
  ),
  rusaylConsumerGoods: party(
    'مخازن الرسيل للسلع الاستهلاكية',
    'Rusayl Consumer Goods Warehouses',
    '+968 2444 3071',
    'الرسيل الصناعية، مسقط',
    'Rusayl Industrial Estate, Muscat',
  ),
  dhofarTrading: party(
    'ظفار للتجارة والتوريدات ش.م.م',
    'Dhofar Trading & Supplies LLC',
    '+968 2321 9046',
    'المستودع، ريسوت الصناعية، صلالة',
    'Warehouse, Raysut Industrial Area, Salalah',
  ),
  nizwaTiles: party(
    'مصنع نزوى للبلاط والرخام',
    'Nizwa Tiles & Marble Factory',
    '+968 2543 1298',
    'المنطقة الصناعية بنزوى',
    'Nizwa Industrial Estate',
  ),
  wahaCeramics: party(
    'معرض الواحة للسيراميك',
    'Al Waha Ceramics Showroom',
    '+968 9571 3349',
    'الخوض، السيب، مسقط',
    'Al Khoudh, Seeb, Muscat',
  ),
  soharHandling: party(
    'شركة صحار للمناولة والتخزين',
    'Sohar Handling & Storage Co.',
    '+968 2685 6128',
    'ساحة البضائع العامة، ميناء صحار',
    'General cargo yard, Sohar Port',
  ),
  buraimiEquipment: party(
    'البريمي للمعدات الثقيلة ش.م.م',
    'Al Buraimi Heavy Equipment LLC',
    '+968 2565 0417',
    'ساحة المعدات، المنطقة الصناعية، البريمي',
    'Equipment yard, Industrial Area, Al Buraimi',
  ),
  alAinMachinery: party(
    'العين للمعدات والآليات',
    'Al Ain Machinery & Equipment',
    '+971 3 721 5568',
    'التسليم عند منفذ حفيت الحدودي',
    'Handover at Hafeet border post',
  ),
  dubaiHeavyEquipment: party(
    'دبي لتجارة المعدات الثقيلة',
    'Dubai Heavy Equipment Trading',
    '+971 4 333 6092',
    'التسليم عند منفذ الوجاجة الحدودي',
    'Handover at Al Wajajah border post',
  ),
} as const satisfies Record<string, Party>;

export interface CargoSpec {
  description_ar: string;
  description_en: string;
  type: CargoType;
  unit: PackageUnit;
  /** Packages per tonne (0 = a fixed number of units, see `units`). */
  perTon: number;
  /** Fixed package count for machinery. */
  units?: number;
  /** Fixed weight in tonnes for machinery. */
  weightTons?: number;
  /** Volume in m³ per tonne (0 = not measured). */
  cbmPerTon: number;
  /** Share of the payload capacity that is loaded. */
  load: readonly [number, number];
}

export const CARGO = {
  frozenFish: {
    description_ar: 'أسماك مجمدة (كنعد وتونة) في كراتين',
    description_en: 'Frozen fish (kingfish and tuna), cartons',
    type: 'frozen',
    unit: 'cartons',
    perTon: 50,
    cbmPerTon: 2.2,
    load: [0.8, 0.97],
  },
  frozenSardines: {
    description_ar: 'سردين مجمد للتصدير في كراتين',
    description_en: 'Frozen sardines for export, cartons',
    type: 'frozen',
    unit: 'cartons',
    perTon: 100,
    cbmPerTon: 2.0,
    load: [0.85, 0.98],
  },
  cementBags: {
    description_ar: 'إسمنت بورتلاندي في أكياس 50 كجم',
    description_en: 'Portland cement, 50 kg bags',
    type: 'bagged',
    unit: 'bags',
    perTon: 20,
    cbmPerTon: 0.75,
    load: [0.88, 1],
  },
  clinker: {
    description_ar: 'كلنكر إسمنت سائب',
    description_en: 'Bulk cement clinker',
    type: 'bulk',
    unit: 'loads',
    perTon: 0,
    units: 1,
    cbmPerTon: 0.7,
    load: [0.9, 1],
  },
  rebar: {
    description_ar: 'حديد تسليح 12–16 ملم في حزم',
    description_en: 'Steel rebar 12–16 mm, bundles',
    type: 'steel',
    unit: 'bundles',
    perTon: 0.5,
    cbmPerTon: 0,
    load: [0.82, 0.98],
  },
  tiles: {
    description_ar: 'بلاط سيراميك وأدوات صحية على طبليات',
    description_en: 'Ceramic tiles and sanitaryware, pallets',
    type: 'building_materials',
    unit: 'pallets',
    perTon: 0.9,
    cbmPerTon: 1.1,
    load: [0.75, 0.95],
  },
  marble: {
    description_ar: 'ألواح رخام وبلاط على طبليات',
    description_en: 'Marble slabs and tiles, pallets',
    type: 'building_materials',
    unit: 'pallets',
    perTon: 0.8,
    cbmPerTon: 0.6,
    load: [0.8, 0.97],
  },
  buildingMix: {
    description_ar: 'مواد بناء متنوعة (بلاط ومواد لاصقة ودهانات)',
    description_en: 'Mixed building materials (tiles, adhesives, paint)',
    type: 'building_materials',
    unit: 'pallets',
    perTon: 1.1,
    cbmPerTon: 1.6,
    load: [0.7, 0.95],
  },
  foodstuff: {
    description_ar: 'مواد غذائية متنوعة (أرز وزيوت ومعلبات)',
    description_en: 'Assorted foodstuff (rice, cooking oil, canned goods)',
    type: 'foodstuff',
    unit: 'pallets',
    perTon: 1.3,
    cbmPerTon: 2.4,
    load: [0.7, 0.92],
  },
  consumerGoods: {
    description_ar: 'سلع استهلاكية ومواد غذائية على طبليات',
    description_en: 'Consumer goods and foodstuff, pallets',
    type: 'foodstuff',
    unit: 'pallets',
    perTon: 1.2,
    cbmPerTon: 2.8,
    load: [0.75, 0.93],
  },
  pipes: {
    description_ar: 'أنابيب فولاذية قطر 8 بوصات',
    description_en: 'Steel line pipes, 8 inch',
    type: 'pipes',
    unit: 'pieces',
    perTon: 2.2,
    cbmPerTon: 0,
    load: [0.78, 0.95],
  },
  generators: {
    description_ar: 'مولدات كهربائية ومعدات موقع',
    description_en: 'Generator sets and site equipment',
    type: 'machinery',
    unit: 'units',
    perTon: 0,
    units: 3,
    weightTons: 27.5,
    cbmPerTon: 0,
    load: [1, 1],
  },
  excavator: {
    description_ar: 'حفارة كاتربيلر 336',
    description_en: 'Caterpillar 336 excavator',
    type: 'machinery',
    unit: 'units',
    perTon: 0,
    units: 1,
    weightTons: 36.5,
    cbmPerTon: 0,
    load: [1, 1],
  },
  wheelLoader: {
    description_ar: 'شيول كوماتسو WA470',
    description_en: 'Komatsu WA470 wheel loader',
    type: 'machinery',
    unit: 'units',
    perTon: 0,
    units: 1,
    weightTons: 24.2,
    cbmPerTon: 0,
    load: [1, 1],
  },
} as const satisfies Record<string, CargoSpec>;

export interface LaneSpec {
  client: string;
  from: string;
  to: string;
  shipper: Party;
  consignee: Party;
  cargo: readonly CargoSpec[];
  /** Runs under monthly contract A or B once that contract has started. */
  contract?: 'A' | 'B';
  /** Extra charge for border runs (customs coordination). */
  surcharge?: Baisa;
}

export const LANES: Readonly<Record<string, LaneSpec>> = {
  'sur-muscat-fish': { client: 'C01', from: 'sur', to: 'muscat', shipper: SITES.surFisheries, consignee: SITES.muscatFishMarket, cargo: [CARGO.frozenFish] },
  'sur-sohar-fish': { client: 'C01', from: 'sur', to: 'sohar', shipper: SITES.surFisheries, consignee: SITES.soharColdExport, cargo: [CARGO.frozenSardines] },
  'sur-ibra-fish': { client: 'C01', from: 'sur', to: 'ibra', shipper: SITES.surFisheries, consignee: SITES.ibraFishMarket, cargo: [CARGO.frozenFish] },
  'sur-muscat-cement': { client: 'C02', from: 'sur', to: 'muscat', shipper: SITES.sharqiyahCement, consignee: SITES.cementDepotMuscat, cargo: [CARGO.cementBags] },
  'sur-ibra-cement': { client: 'C02', from: 'sur', to: 'ibra', shipper: SITES.sharqiyahCement, consignee: SITES.cementDepotIbra, cargo: [CARGO.cementBags], contract: 'A' },
  'sur-ibra-clinker': { client: 'C02', from: 'sur', to: 'ibra', shipper: SITES.sharqiyahCement, consignee: SITES.cementDepotIbra, cargo: [CARGO.clinker], contract: 'A' },
  'sur-muscat-clinker': { client: 'C02', from: 'sur', to: 'muscat', shipper: SITES.sharqiyahCement, consignee: SITES.cementDepotMuscat, cargo: [CARGO.clinker] },
  'sohar-muscat-steel': { client: 'C03', from: 'sohar', to: 'muscat', shipper: SITES.batinahSteel, consignee: SITES.khuwairContracting, cargo: [CARGO.rebar] },
  'sohar-sur-steel': { client: 'C03', from: 'sohar', to: 'sur', shipper: SITES.batinahSteel, consignee: SITES.rasAlHaddContracting, cargo: [CARGO.rebar] },
  'sohar-wajajah-steel': { client: 'C03', from: 'sohar', to: 'al_wajajah', shipper: SITES.batinahSteel, consignee: SITES.hattaBuilding, cargo: [CARGO.rebar], surcharge: omr(35) },
  'sohar-khatmat-steel': { client: 'C03', from: 'sohar', to: 'khatmat_malaha', shipper: SITES.batinahSteel, consignee: SITES.fujairahSteel, cargo: [CARGO.rebar], surcharge: omr(35) },
  'sohar-rubalkhali-steel': { client: 'C03', from: 'sohar', to: 'rub_al_khali', shipper: SITES.batinahSteel, consignee: SITES.ahsaBuilding, cargo: [CARGO.rebar], surcharge: omr(45) },
  'muscat-nizwa-food': { client: 'C04', from: 'muscat', to: 'nizwa', shipper: SITES.nakheelFood, consignee: SITES.nizwaHypermarket, cargo: [CARGO.foodstuff], contract: 'B' },
  'muscat-sur-food': { client: 'C04', from: 'muscat', to: 'sur', shipper: SITES.nakheelFood, consignee: SITES.surShoppingCentre, cargo: [CARGO.foodstuff] },
  'muscat-duqm-pipes': { client: 'C05', from: 'muscat', to: 'duqm', shipper: SITES.muscatPipes, consignee: SITES.wustaOilfield, cargo: [CARGO.pipes] },
  'muscat-duqm-machinery': { client: 'C05', from: 'muscat', to: 'duqm', shipper: SITES.muscatPipes, consignee: SITES.duqmPetroleum, cargo: [CARGO.generators] },
  'muscat-sohar-tiles': { client: 'C06', from: 'muscat', to: 'sohar', shipper: SITES.darAlEmara, consignee: SITES.darAlEmaraSohar, cargo: [CARGO.tiles] },
  'muscat-sur-building': { client: 'C06', from: 'muscat', to: 'sur', shipper: SITES.darAlEmara, consignee: SITES.binAlawiBuilding, cargo: [CARGO.buildingMix] },
  'muscat-salalah-general': { client: 'C07', from: 'muscat', to: 'salalah', shipper: SITES.rusaylConsumerGoods, consignee: SITES.dhofarTrading, cargo: [CARGO.consumerGoods] },
  'nizwa-muscat-marble': { client: 'C08', from: 'nizwa', to: 'muscat', shipper: SITES.nizwaTiles, consignee: SITES.wahaCeramics, cargo: [CARGO.marble] },
  'nizwa-sur-tiles': { client: 'C08', from: 'nizwa', to: 'sur', shipper: SITES.nizwaTiles, consignee: SITES.binAlawiBuilding, cargo: [CARGO.marble] },
  'sohar-buraimi-equipment': { client: 'C09', from: 'sohar', to: 'buraimi', shipper: SITES.soharHandling, consignee: SITES.buraimiEquipment, cargo: [CARGO.excavator, CARGO.wheelLoader] },
  'buraimi-hafeet-equipment': { client: 'C09', from: 'buraimi', to: 'hafeet', shipper: SITES.buraimiEquipment, consignee: SITES.alAinMachinery, cargo: [CARGO.wheelLoader], surcharge: omr(35) },
  'sohar-wajajah-equipment': { client: 'C09', from: 'sohar', to: 'al_wajajah', shipper: SITES.soharHandling, consignee: SITES.dubaiHeavyEquipment, cargo: [CARGO.excavator], surcharge: omr(35) },
};

/** Fuel station nearest to each corridor node. */
export const STATIONS: Readonly<Record<string, { ar: string; en: string }>> = {
  sur: { ar: 'محطة نفط عُمان، صور الصناعية', en: 'Oman Oil station, Sur Industrial' },
  muscat: { ar: 'محطة شل، الرسيل', en: 'Shell station, Rusayl' },
  khazaen: { ar: 'محطة شل، بركاء', en: 'Shell station, Barka' },
  sohar: { ar: 'محطة المها، طريق ميناء صحار', en: 'Al Maha station, Sohar Port Road' },
  khatmat_malaha: { ar: 'محطة المها، شناص', en: 'Al Maha station, Shinas' },
  al_wajajah: { ar: 'محطة المها، شناص', en: 'Al Maha station, Shinas' },
  buraimi: { ar: 'محطة نفط عُمان، البريمي', en: 'Oman Oil station, Al Buraimi' },
  hafeet: { ar: 'محطة نفط عُمان، البريمي', en: 'Oman Oil station, Al Buraimi' },
  ibri: { ar: 'محطة نفط عُمان، عبري', en: 'Oman Oil station, Ibri' },
  rub_al_khali: { ar: 'محطة نفط عُمان، عبري', en: 'Oman Oil station, Ibri' },
  nizwa: { ar: 'محطة نفط عُمان، فرق', en: 'Oman Oil station, Firq' },
  ibra: { ar: 'محطة شل، إبراء', en: 'Shell station, Ibra' },
  sinaw: { ar: 'محطة المها، سناو', en: 'Al Maha station, Sinaw' },
  adam: { ar: 'محطة شل، أدم', en: 'Shell station, Adam' },
  haima: { ar: 'محطة المها، هيماء', en: 'Al Maha station, Haima' },
  duqm: { ar: 'محطة المها، الدقم', en: 'Al Maha station, Duqm' },
  thumrait: { ar: 'محطة نفط عُمان، ثمريت', en: 'Oman Oil station, Thumrait' },
  salalah: { ar: 'محطة شل، ريسوت', en: 'Shell station, Raysut' },
  al_mazyunah: { ar: 'محطة نفط عُمان، ثمريت', en: 'Oman Oil station, Thumrait' },
};

/** People who sign for deliveries. */
export const RECEIVERS: readonly { ar: string; en: string }[] = [
  { ar: 'خلفان بن سعيد الراشدي', en: 'Khalfan bin Said Al Rashdi' },
  { ar: 'محمد بن ناصر السعدي', en: 'Mohammed bin Nasser Al Saadi' },
  { ar: 'أنور حسين', en: 'Anwar Hussain' },
  { ar: 'سلطان بن حمد الحجري', en: 'Sultan bin Hamad Al Hajri' },
  { ar: 'براديب كومار', en: 'Pradeep Kumar' },
  { ar: 'عيسى بن خميس الزدجالي', en: 'Issa bin Khamis Al Zadjali' },
  { ar: 'فهد بن سالم الوهيبي', en: 'Fahad bin Salim Al Wahaibi' },
  { ar: 'شاهد إقبال', en: 'Shahid Iqbal' },
  { ar: 'مازن بن علي العامري', en: 'Mazin bin Ali Al Amri' },
  { ar: 'يحيى بن راشد المقبالي', en: 'Yahya bin Rashid Al Maqbali' },
];

export const NOTES = {
  weighbridge: { ar: 'وزن الشاحنة في محطة الميزان', en: 'Weighbridge check' },
  gate: { ar: 'بانتظار تصريح الدخول عند البوابة', en: 'Waiting for clearance at the gate' },
  customs: { ar: 'إجراءات الجمارك عند المنفذ', en: 'Customs formalities at the border post' },
  rest: { ar: 'استراحة السائق والتزود بالوقود', en: 'Driver rest and refuelling' },
  late: [
    { ar: 'ازدحام عند البوابة أخّر التفريغ', en: 'Congestion at the gate delayed unloading' },
    { ar: 'عطل في أحد الإطارات على الطريق وتم تبديله', en: 'Tyre failure on the road; the wheel was changed' },
    { ar: 'التخليص الجمركي استغرق أطول من المتوقع', en: 'Customs clearance took longer than planned' },
    { ar: 'إغلاق مؤقت للطريق بسبب الأمطار', en: 'The road was closed for a while because of rain' },
    { ar: 'تأخر التحميل لدى الشاحن', en: 'Loading at the shipper started late' },
  ],
} as const;

export interface JobSpec {
  /** Fleet number of the vehicle the job card is for. */
  vehicle: string;
  /** Truck whose idle time the job is scheduled in (a trailer follows its tractor). */
  scheduleWith: string;
  /** Nominal age of the job in days. */
  daysAgo: number;
  type: MaintenanceType;
  description_ar: string;
  description_en: string;
  vendor_ar: string;
  vendor_en: string;
  labourCost: Baisa;
  partsCost: Baisa;
  vatable: boolean;
  /** Still open in the workshop. */
  open?: boolean;
}

const DARWAS_WORKSHOP = { vendor_ar: 'ورشة درواس، صور', vendor_en: 'Darwas workshop, Sur' };
const RUSAYL_TRUCKS = { vendor_ar: 'ورشة الرسيل للشاحنات، مسقط', vendor_en: 'Rusayl Truck Workshop, Muscat' };
const GULF_TYRES = { vendor_ar: 'مركز الخليج للإطارات، الرسيل', vendor_en: 'Gulf Tyre Centre, Rusayl' };
const THERMO = { vendor_ar: 'مركز خدمة وحدات التبريد، مسقط', vendor_en: 'Reefer unit service centre, Muscat' };

export const JOB_SPECS: readonly JobSpec[] = [
  {
    vehicle: 'TR-01',
    scheduleWith: 'TR-01',
    daysAgo: 38,
    type: 'tires',
    description_ar: 'تبديل الإطارين الأماميين مقاس 315/80R22.5',
    description_en: 'Two steer tyres replaced, 315/80R22.5',
    ...GULF_TYRES,
    labourCost: omr(6),
    partsCost: omr(188),
    vatable: true,
  },
  {
    vehicle: 'TR-02',
    scheduleWith: 'TR-02',
    daysAgo: 44,
    type: 'service',
    description_ar: 'صيانة دورية: زيت المحرك والفلاتر',
    description_en: 'Periodic service: engine oil and filters',
    ...DARWAS_WORKSHOP,
    labourCost: omr(12),
    partsCost: omr(64),
    vatable: false,
  },
  {
    vehicle: 'TR-02',
    scheduleWith: 'TR-02',
    daysAgo: 15,
    type: 'repair',
    description_ar: 'إصلاح ضاغط المكيف وتعبئة الغاز',
    description_en: 'AC compressor repaired and regassed',
    vendor_ar: 'ورشة النجمة للتكييف، صور',
    vendor_en: 'Al Najma AC Workshop, Sur',
    labourCost: omr(18),
    partsCost: omr(58),
    vatable: true,
  },
  {
    vehicle: 'TL-05',
    scheduleWith: 'TR-02',
    daysAgo: 41,
    type: 'service',
    description_ar: 'صيانة وحدة تبريد المقطورة',
    description_en: 'Trailer reefer unit serviced',
    ...THERMO,
    labourCost: omr(22),
    partsCost: omr(54),
    vatable: true,
  },
  {
    vehicle: 'TR-03',
    scheduleWith: 'TR-03',
    daysAgo: 52,
    type: 'tires',
    description_ar: 'تبديل إطارين للمحور الخلفي',
    description_en: 'Two drive-axle tyres replaced',
    ...GULF_TYRES,
    labourCost: omr(6),
    partsCost: omr(192),
    vatable: true,
  },
  {
    vehicle: 'TR-03',
    scheduleWith: 'TR-03',
    daysAgo: 30,
    type: 'service',
    description_ar: 'صيانة دورية: زيت المحرك والفلاتر وفحص الفرامل',
    description_en: 'Periodic service: engine oil, filters and brake check',
    ...DARWAS_WORKSHOP,
    labourCost: omr(12),
    partsCost: omr(72),
    vatable: false,
  },
  {
    vehicle: 'TL-03',
    scheduleWith: 'TR-03',
    daysAgo: 29,
    type: 'repair',
    description_ar: 'إصلاح الأسطوانة الهيدروليكية لمنحدر التحميل',
    description_en: 'Hydraulic cylinder of the loading ramp repaired',
    ...RUSAYL_TRUCKS,
    labourCost: omr(20),
    partsCost: omr(68),
    vatable: true,
  },
  {
    vehicle: 'TR-04',
    scheduleWith: 'TR-04',
    daysAgo: 21,
    type: 'service',
    description_ar: 'صيانة دورية لدى الوكالة: زيت المحرك والفلاتر',
    description_en: 'Periodic dealer service: engine oil and filters',
    vendor_ar: 'وكالة فولفو للشاحنات، مسقط',
    vendor_en: 'Volvo Trucks dealer, Muscat',
    labourCost: omr(16),
    partsCost: omr(84),
    vatable: true,
  },
  {
    vehicle: 'TR-04',
    scheduleWith: 'TR-04',
    daysAgo: 6,
    type: 'inspection',
    description_ar: 'الفحص الفني السنوي لتجديد الملكية',
    description_en: 'Annual roadworthiness inspection for the Mulkiya renewal',
    vendor_ar: 'الفحص الفني، شرطة عُمان السلطانية',
    vendor_en: 'Royal Oman Police vehicle inspection',
    labourCost: omr(15),
    partsCost: 0,
    vatable: false,
  },
  {
    vehicle: 'TR-05',
    scheduleWith: 'TR-05',
    daysAgo: 55,
    type: 'tires',
    description_ar: 'تبديل إطارين للمحور الخلفي',
    description_en: 'Two drive-axle tyres replaced',
    ...GULF_TYRES,
    labourCost: omr(6),
    partsCost: omr(176),
    vatable: true,
  },
  {
    vehicle: 'TR-05',
    scheduleWith: 'TR-05',
    daysAgo: 27,
    type: 'repair',
    description_ar: 'تبديل بطانات الفرامل الخلفية',
    description_en: 'Rear brake linings replaced',
    ...RUSAYL_TRUCKS,
    labourCost: omr(24),
    partsCost: omr(82),
    vatable: true,
  },
  {
    vehicle: 'TR-06',
    scheduleWith: 'TR-06',
    daysAgo: 47,
    type: 'repair',
    description_ar: 'تبديل الدينامو',
    description_en: 'Alternator replaced',
    vendor_ar: 'المتحدة لكهرباء السيارات، المعبيلة',
    vendor_en: 'United Auto Electrical, Al Maabilah',
    labourCost: omr(12),
    partsCost: omr(52),
    vatable: true,
  },
  {
    vehicle: 'TR-06',
    scheduleWith: 'TR-06',
    daysAgo: 12,
    type: 'service',
    description_ar: 'صيانة دورية: زيت المحرك والفلاتر',
    description_en: 'Periodic service: engine oil and filters',
    ...DARWAS_WORKSHOP,
    labourCost: omr(10),
    partsCost: omr(46),
    vatable: false,
  },
  {
    vehicle: 'TR-07',
    scheduleWith: 'TR-07',
    daysAgo: 35,
    type: 'service',
    description_ar: 'صيانة دورية: زيت المحرك والفلاتر',
    description_en: 'Periodic service: engine oil and filters',
    ...DARWAS_WORKSHOP,
    labourCost: omr(10),
    partsCost: omr(44),
    vatable: false,
  },
  {
    vehicle: 'TR-07',
    scheduleWith: 'TR-07',
    daysAgo: 9,
    type: 'repair',
    description_ar: 'صيانة وحدة التبريد وتبديل السير',
    description_en: 'Reefer unit serviced and drive belt replaced',
    ...THERMO,
    labourCost: omr(26),
    partsCost: omr(74),
    vatable: true,
  },
  {
    vehicle: 'TR-08',
    scheduleWith: 'TR-08',
    daysAgo: 33,
    type: 'tires',
    description_ar: 'تبديل إطارين خلفيين مقاس 11R22.5',
    description_en: 'Two rear tyres replaced, 11R22.5',
    vendor_ar: 'محلات صور للإطارات',
    vendor_en: 'Sur Tyre Shop',
    labourCost: omr(6),
    partsCost: omr(164),
    vatable: true,
  },
  {
    vehicle: 'TR-08',
    scheduleWith: 'TR-08',
    daysAgo: 2,
    type: 'repair',
    description_ar: 'إصلاح علبة التروس',
    description_en: 'Gearbox overhaul',
    ...DARWAS_WORKSHOP,
    labourCost: omr(60),
    partsCost: omr(340),
    vatable: false,
    open: true,
  },
  {
    vehicle: 'TR-09',
    scheduleWith: 'TR-09',
    daysAgo: 24,
    type: 'accident',
    description_ar: 'إصلاح الصدام الخلفي والأضواء بعد حادث بسيط',
    description_en: 'Rear bumper and tail lights repaired after a minor collision',
    vendor_ar: 'ورشة الشرقية للسمكرة، صور',
    vendor_en: 'Al Sharqiyah Body Shop, Sur',
    labourCost: omr(30),
    partsCost: omr(66),
    vatable: true,
  },
  {
    vehicle: 'TR-10',
    scheduleWith: 'TR-10',
    daysAgo: 18,
    type: 'service',
    description_ar: 'صيانة دورية: زيت المحرك والفلاتر',
    description_en: 'Periodic service: engine oil and filters',
    ...DARWAS_WORKSHOP,
    labourCost: omr(10),
    partsCost: omr(44),
    vatable: false,
  },
];
