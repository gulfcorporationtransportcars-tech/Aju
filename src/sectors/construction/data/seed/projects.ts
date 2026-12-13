/** Seed master data — the three demo projects and their bills of quantities. */
import type { ProjectType, Unit } from '../types';

export interface SeedBoqItem {
  code: string;
  section_en: string;
  section_ar: string;
  description_en: string;
  description_ar: string;
  unit: Unit;
  quantity: number;
  /** OMR per unit (contract selling rate). */
  rate: number;
  /** Cost budget as shares of the item amount: material, labour, equipment, subcontract. */
  budget: readonly [number, number, number, number];
  /** Cumulative progress % today. */
  progress: number;
  /** Actual cost to date ÷ (budget × progress). >1 = running over. */
  factor: number;
  /** Day offsets between which the item's earlier costs were incurred. */
  window: readonly [number, number];
}

export interface SeedProject {
  key: string;
  name_en: string;
  name_ar: string;
  clientName_en: string;
  clientName_ar: string;
  clientContact: string;
  clientContact_en: string;
  clientPhone: string;
  type: ProjectType;
  location_en: string;
  location_ar: string;
  wilayat_en: string;
  wilayat_ar: string;
  /** OMR */
  contractValue: number;
  /** Day offsets from today. */
  createdDay: number;
  startDay: number;
  handoverDay: number;
  advancePct: number;
  advanceRecoveryPct: number;
  retentionPct: number;
  retentionCapPct?: number;
  dlpMonths: number;
  paymentTermsDays: number;
  /** Signed but not started: stays in `planning` (no start, no advance, no cost). */
  planning?: boolean;
  boq: readonly SeedBoqItem[];
}

const SEC = {
  sub: ['Substructure', 'أعمال الأساسات'],
  sup: ['Superstructure', 'الهيكل الخرساني'],
  blk: ['Blockwork', 'أعمال الطابوق'],
  fin: ['Finishes', 'التشطيبات'],
  mep: ['MEP', 'الأعمال الكهربائية والصحية'],
  ext: ['External works', 'الأعمال الخارجية'],
} as const;

type Row = [
  code: string,
  section: keyof typeof SEC,
  description_en: string,
  description_ar: string,
  unit: Unit,
  quantity: number,
  rate: number,
  budget: readonly [number, number, number, number],
  progress: number,
  factor: number,
  window: readonly [number, number],
];

const boq = (rows: readonly Row[]): SeedBoqItem[] =>
  rows.map(([code, section, description_en, description_ar, unit, quantity, rate, budget, progress, factor, window]) => ({
    code,
    section_en: SEC[section][0],
    section_ar: SEC[section][1],
    description_en,
    description_ar,
    unit,
    quantity,
    rate,
    budget,
    progress,
    factor,
    window,
  }));

/** Active residential villa (G+1) in Sur — contract OMR 86,500, about 55 % complete. */
export const VILLA: SeedProject = {
  key: 'villa',
  name_en: 'Residential villa (G+1), Sukaikrah',
  name_ar: 'فيلا سكنية (أرضي + أول)، سكيكرة',
  clientName_en: 'Khalfan bin Said Al Mukhaini',
  clientName_ar: 'خلفان بن سعيد المخيني',
  clientContact: 'خلفان المخيني',
  clientContact_en: 'Khalfan Al Mukhaini',
  clientPhone: '+968 9925 4410',
  type: 'villa',
  location_en: 'Plot 1482, Sukaikrah, Sur',
  location_ar: 'القطعة 1482، سكيكرة، صور',
  wilayat_en: 'Sur',
  wilayat_ar: 'صور',
  contractValue: 86500,
  createdDay: -216,
  startDay: -210,
  handoverDay: 95,
  advancePct: 10,
  advanceRecoveryPct: 10,
  retentionPct: 10,
  retentionCapPct: 5,
  dlpMonths: 12,
  paymentTermsDays: 30,
  boq: boq([
    ['A.1', 'sub', 'Excavation, backfilling and compaction', 'أعمال الحفر والردم والدك', 'm3', 420, 4.5, [0.06, 0.22, 0.52, 0], 100, 0.97, [-208, -196]],
    ['A.2', 'sub', 'Blinding and reinforced concrete footings', 'خرسانة النظافة والقواعد المسلحة', 'm3', 62, 78, [0.58, 0.17, 0.06, 0], 100, 0.99, [-196, -180]],
    ['A.3', 'sub', 'Neck columns, tie beams and slab on grade', 'رقاب الأعمدة والميدات وبلاطة الأرضية', 'm3', 58, 82, [0.57, 0.18, 0.06, 0], 100, 0.96, [-180, -160]],
    ['A.4', 'sub', 'Anti-termite treatment and substructure waterproofing', 'مكافحة النمل الأبيض وعزل الأساسات', 'm2', 310, 2.8, [0, 0, 0, 0.8], 100, 1, [-185, -175]],
    ['B.1', 'sup', 'Ground floor columns, beams and first-floor slab', 'أعمدة وجسور الطابق الأرضي وبلاطة الطابق الأول', 'm3', 96, 92, [0.58, 0.19, 0.06, 0], 100, 0.98, [-160, -120]],
    ['B.2', 'sup', 'First floor columns, beams and roof slab', 'أعمدة وجسور الطابق الأول وبلاطة السطح', 'm3', 88, 94, [0.58, 0.19, 0.06, 0], 100, 1.07, [-120, -85]],
    ['B.3', 'sup', 'Staircase, parapets and lintels', 'الدرج ودروة السطح والأعتاب', 'm3', 21, 98, [0.52, 0.24, 0.07, 0], 80, 0.97, [-90, -34]],
    ['C.1', 'blk', 'External blockwork, 8" hollow block', 'جدران خارجية من الطابوق المفرّغ 8 بوصة', 'm2', 640, 7.2, [0.5, 0.3, 0.03, 0], 100, 1.11, [-100, -45]],
    ['C.2', 'blk', 'Internal blockwork, 6" and 4" hollow block', 'جدران داخلية من الطابوق المفرّغ 6 و4 بوصة', 'm2', 520, 6.1, [0.48, 0.31, 0.03, 0], 80, 0.98, [-80, -34]],
    ['D.1', 'fin', 'Internal plaster to walls and ceilings', 'بياض داخلي للجدران والأسقف', 'm2', 2150, 1.9, [0.3, 0.48, 0.04, 0], 50, 1.32, [-50, -34]],
    ['D.2', 'fin', 'External plaster', 'بياض خارجي', 'm2', 980, 2.4, [0.3, 0.44, 0.09, 0], 35, 0.98, [-40, -34]],
    ['D.3', 'fin', 'Floor and wall tiling', 'تبليط الأرضيات والجدران', 'm2', 610, 8.5, [0.54, 0.28, 0.01, 0], 10, 0.95, [-36, -34]],
    ['D.4', 'fin', 'Internal and external painting', 'الدهانات الداخلية والخارجية', 'm2', 3100, 1.3, [0.4, 0.42, 0.02, 0], 0, 1, [-34, -34]],
    ['D.5', 'fin', 'Gypsum board false ceilings', 'أسقف معلّقة من ألواح الجبس', 'm2', 380, 6.5, [0, 0, 0, 0.82], 0, 1, [-34, -34]],
    ['D.6', 'fin', 'Wooden doors and joinery', 'الأبواب الخشبية وأعمال النجارة', 'nr', 18, 165, [0.62, 0.18, 0, 0], 0, 1, [-34, -34]],
    ['D.7', 'fin', 'Aluminium windows and glazing', 'نوافذ الألمنيوم والزجاج', 'm2', 86, 48, [0, 0, 0, 0.84], 10, 1, [-34, -34]],
    ['E.1', 'mep', 'Electrical conduits, boxes and wiring (first fix)', 'تمديدات المواسير والعلب والأسلاك الكهربائية (التأسيس)', 'ls', 1, 3950, [0.38, 0, 0.01, 0.4], 70, 0.97, [-150, -34]],
    ['E.2', 'mep', 'Electrical fittings and distribution boards (second fix)', 'تركيب المفاتيح والإنارة ولوحات التوزيع (التشطيب)', 'ls', 1, 3400, [0.6, 0, 0, 0.22], 0, 1, [-34, -34]],
    ['E.3', 'mep', 'Plumbing and drainage', 'أعمال السباكة والصرف الصحي', 'ls', 1, 4650, [0.5, 0.32, 0.01, 0], 45, 0.96, [-140, -34]],
    ['E.4', 'mep', 'Sanitary ware and fittings', 'الأطقم والتجهيزات الصحية', 'nr', 6, 350, [0.68, 0.14, 0, 0], 0, 1, [-34, -34]],
    ['F.1', 'ext', 'Roof waterproofing and screed', 'عزل السطح وخرسانة الميول', 'm2', 290, 6.2, [0, 0, 0, 0.82], 40, 1, [-60, -34]],
    ['F.2', 'ext', 'Boundary wall and gates', 'السور الخارجي والبوابات', 'm', 118, 32, [0.5, 0.28, 0.06, 0], 15, 0.9, [-34, -34]],
    ['F.3', 'ext', 'Interlock paving and septic tank', 'تبليط الإنترلوك وخزان الصرف', 'ls', 1, 2314, [0.52, 0.26, 0.06, 0], 0, 1, [-34, -34]],
  ]),
};

/** Villa BOQ progress % at each interim certificate (items not listed are 0). */
export const VILLA_IPC_PROGRESS: readonly Record<string, number>[] = [
  { 'A.1': 100, 'A.2': 100, 'A.3': 100, 'A.4': 100, 'B.1': 60 },
  { 'A.1': 100, 'A.2': 100, 'A.3': 100, 'A.4': 100, 'B.1': 100, 'B.2': 100, 'B.3': 40, 'C.1': 70, 'C.2': 30 },
  {
    'A.1': 100, 'A.2': 100, 'A.3': 100, 'A.4': 100, 'B.1': 100, 'B.2': 100, 'B.3': 70, 'C.1': 100, 'C.2': 70,
    'D.1': 35, 'D.2': 10, 'E.1': 55, 'E.3': 35, 'F.1': 40,
  },
];

/** Active commercial building (G+3) in Sur — contract OMR 412,000, about 30 % complete. */
export const COMMERCIAL: SeedProject = {
  key: 'commercial',
  name_en: 'Commercial building (G+3), Sur Commercial Street',
  name_ar: 'مبنى تجاري (أرضي + 3 طوابق)، الشارع التجاري بصور',
  clientName_en: 'Arabian Sea Investment LLC',
  clientName_ar: 'شركة بحر العرب للاستثمار ش.م.م',
  clientContact: 'م. مازن الزدجالي',
  clientContact_en: 'Eng. Mazin Al Zadjali',
  clientPhone: '+968 2554 0036',
  type: 'commercial',
  location_en: 'Plot 317, Commercial Street, Bilad Sur',
  location_ar: 'القطعة 317، الشارع التجاري، بلاد صور',
  wilayat_en: 'Sur',
  wilayat_ar: 'صور',
  contractValue: 412000,
  createdDay: -158,
  startDay: -150,
  handoverDay: 330,
  advancePct: 10,
  advanceRecoveryPct: 15,
  retentionPct: 10,
  retentionCapPct: 5,
  dlpMonths: 12,
  paymentTermsDays: 45,
  boq: boq([
    ['A.1', 'sub', 'Excavation, dewatering and backfilling', 'الحفر ونزح المياه والردم', 'ls', 1, 14800, [0.05, 0.15, 0.4, 0.22], 100, 1.09, [-148, -118]],
    ['A.2', 'sub', 'Raft foundation and substructure concrete', 'اللبشة الخرسانية وخرسانات الأساسات', 'm3', 420, 96, [0.6, 0.17, 0.06, 0], 100, 0.98, [-120, -80]],
    ['A.3', 'sub', 'Substructure waterproofing', 'عزل الأساسات', 'm2', 1150, 4.2, [0.55, 0.25, 0, 0], 100, 0.96, [-95, -78]],
    ['B.1', 'sup', 'Reinforced concrete frame, ground floor', 'الهيكل الخرساني للطابق الأرضي', 'm3', 310, 118, [0.59, 0.19, 0.07, 0], 100, 0.99, [-80, -34]],
    ['B.2', 'sup', 'Reinforced concrete frame, first floor', 'الهيكل الخرساني للطابق الأول', 'm3', 295, 118, [0.59, 0.19, 0.07, 0], 60, 0.97, [-34, -34]],
    ['B.3', 'sup', 'Reinforced concrete frame, second floor', 'الهيكل الخرساني للطابق الثاني', 'm3', 295, 119, [0.59, 0.19, 0.07, 0], 0, 1, [-34, -34]],
    ['B.4', 'sup', 'Reinforced concrete frame, third floor and roof', 'الهيكل الخرساني للطابق الثالث والسطح', 'm3', 305, 121, [0.59, 0.19, 0.07, 0], 0, 1, [-34, -34]],
    ['C.1', 'blk', 'External and internal blockwork', 'جدران الطابوق الخارجية والداخلية', 'm2', 5200, 7.4, [0.5, 0.3, 0.03, 0], 0, 1, [-34, -34]],
    ['D.1', 'fin', 'Internal and external plaster', 'البياض الداخلي والخارجي', 'm2', 14800, 2.1, [0.3, 0.46, 0.06, 0], 0, 1, [-34, -34]],
    ['D.2', 'fin', 'Floor and wall tiling', 'تبليط الأرضيات والجدران', 'm2', 3900, 10.5, [0.56, 0.26, 0.01, 0], 0, 1, [-34, -34]],
    ['D.3', 'fin', 'Painting and decoration', 'الدهانات والديكور', 'm2', 16500, 1.5, [0.4, 0.42, 0.02, 0], 0, 1, [-34, -34]],
    ['D.4', 'fin', 'Aluminium, glazing and shopfronts', 'الألمنيوم والزجاج وواجهات المحلات', 'm2', 640, 52, [0, 0, 0, 0.85], 0, 1, [-34, -34]],
    ['E.1', 'mep', 'Electrical installation', 'الأعمال الكهربائية', 'ls', 1, 21600, [0, 0, 0, 0.84], 5, 1, [-34, -34]],
    ['E.2', 'mep', 'Plumbing, drainage and fire fighting', 'السباكة والصرف ومكافحة الحريق', 'ls', 1, 12310, [0, 0, 0, 0.84], 5, 1, [-34, -34]],
    ['F.1', 'ext', 'External works and parking', 'الأعمال الخارجية ومواقف السيارات', 'ls', 1, 6200, [0.5, 0.26, 0.08, 0], 0, 1, [-34, -34]],
  ]),
};

/**
 * Commercial BOQ progress % at each of its certificates (about one a month and a half, as the consultant
 * certifies): substructure, then the ground-floor frame. The latest one is certified in the current month.
 */
export const COMMERCIAL_IPC_PROGRESS: readonly Record<string, number>[] = [
  { 'A.1': 100, 'A.2': 60, 'A.3': 30 },
  { 'A.1': 100, 'A.2': 100, 'A.3': 100, 'B.1': 42 },
  { 'A.1': 100, 'A.2': 100, 'A.3': 100, 'B.1': 80 },
];

/** Completed boundary wall and ancillary works, now in its defects liability period. */
export const BOUNDARY: SeedProject = {
  key: 'boundary',
  name_en: 'Boundary wall and ancillary works, Al Kamil cold stores',
  name_ar: 'سور خارجي وأعمال ملحقة، مخازن التبريد بالكامل',
  clientName_en: 'Al Kamil Storage & Cold Stores Est.',
  clientName_ar: 'مؤسسة الكامل للتخزين والتبريد',
  clientContact: 'ناصر الهاجري',
  clientContact_en: 'Nasser Al Hajri',
  clientPhone: '+968 9940 2715',
  type: 'infrastructure',
  location_en: 'Industrial plot 64, Al Kamil',
  location_ar: 'القطعة الصناعية 64، الكامل',
  wilayat_en: 'Al Kamil Wal Wafi',
  wilayat_ar: 'الكامل والوافي',
  contractValue: 38400,
  createdDay: -306,
  startDay: -300,
  handoverDay: -160,
  advancePct: 0,
  advanceRecoveryPct: 0,
  retentionPct: 10,
  // A short maintenance period for minor works: it has ended, so the second half of the retention is due.
  dlpMonths: 4,
  paymentTermsDays: 30,
  boq: boq([
    ['1.1', 'sub', 'Excavation and reinforced strip footings', 'الحفر والقواعد الشريطية المسلحة', 'm3', 185, 42, [0.52, 0.2, 0.12, 0], 100, 0.97, [-298, -262]],
    ['1.2', 'blk', 'Boundary wall in 8" blockwork, 2.4 m high', 'سور من الطابوق 8 بوصة بارتفاع 2.4 م', 'm2', 1480, 9.5, [0.52, 0.28, 0.03, 0], 100, 0.99, [-270, -205]],
    ['1.3', 'fin', 'Plaster and paint to both faces of the wall', 'بياض ودهان وجهي السور', 'm2', 2960, 2.6, [0.32, 0.46, 0.05, 0], 100, 0.95, [-215, -165]],
    ['1.4', 'ext', 'Sliding steel gates', 'بوابات حديدية منزلقة', 'nr', 2, 1450, [0, 0, 0, 0.84], 100, 1, [-190, -165]],
    ['1.5', 'ext', 'Guard room, 3 × 4 m', 'غرفة حارس بمقاس 3 × 4 م', 'ls', 1, 3650, [0.52, 0.28, 0.03, 0], 100, 0.98, [-225, -160]],
    ['1.6', 'ext', 'Car shade and interlock paving', 'مظلة سيارات وتبليط إنترلوك', 'ls', 1, 2324, [0.5, 0.24, 0.05, 0.05], 100, 0.96, [-185, -155]],
  ]),
};

/** Contract signed last week, mobilisation next month: a project still in planning. */
export const FITOUT: SeedProject = {
  key: 'fitout',
  name_en: 'Dental clinic fit-out, Al Ayjah',
  name_ar: 'تجهيز عيادة أسنان، العيجة',
  clientName_en: 'Al Ayjah Medical Centre',
  clientName_ar: 'مركز العيجة الطبي',
  clientContact: 'د. منى الغيلاني',
  clientContact_en: 'Dr. Muna Al Ghailani',
  clientPhone: '+968 9918 3307',
  type: 'fit_out',
  location_en: 'Ground floor, building 41, Al Ayjah, Sur',
  location_ar: 'الطابق الأرضي، المبنى 41، العيجة، صور',
  wilayat_en: 'Sur',
  wilayat_ar: 'صور',
  contractValue: 24600,
  createdDay: -6,
  startDay: 18,
  handoverDay: 88,
  advancePct: 10,
  advanceRecoveryPct: 10,
  retentionPct: 5,
  dlpMonths: 12,
  paymentTermsDays: 30,
  planning: true,
  boq: boq([
    ['1.1', 'blk', 'Gypsum board partitions and sound insulation', 'قواطع من ألواح الجبس مع عزل صوتي', 'm2', 260, 14.5, [0.5, 0.32, 0.02, 0], 0, 1, [0, 0]],
    ['1.2', 'fin', 'Vinyl flooring and wall protection', 'أرضيات فينيل وحماية الجدران', 'm2', 210, 18, [0.6, 0.25, 0, 0], 0, 1, [0, 0]],
    ['1.3', 'fin', 'False ceilings and painting', 'أسقف معلّقة ودهانات', 'm2', 230, 9.5, [0.45, 0.38, 0.02, 0], 0, 1, [0, 0]],
    ['1.4', 'mep', 'Dental chair services: power, water, suction and compressed air', 'تمديدات كراسي الأسنان: كهرباء وماء وشفط وهواء مضغوط', 'ls', 1, 8640, [0, 0, 0, 0.84], 0, 1, [0, 0]],
    ['1.5', 'mep', 'Lighting, sockets and data points', 'الإنارة والمقابس ونقاط الشبكة', 'ls', 1, 6225, [0.55, 0.3, 0, 0], 0, 1, [0, 0]],
  ]),
};

/** Boundary-wall BOQ progress % at each of its three certificates. */
export const BOUNDARY_IPC_PROGRESS: readonly Record<string, number>[] = [
  { '1.1': 100, '1.2': 50 },
  { '1.1': 100, '1.2': 100, '1.3': 60, '1.5': 50 },
  { '1.1': 100, '1.2': 100, '1.3': 100, '1.4': 100, '1.5': 100, '1.6': 100 },
];
