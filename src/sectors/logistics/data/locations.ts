/**
 * Oman corridor network: the nodes Darwas trucks run between (cities, ports,
 * free zones, border crossings) and the road legs that connect them.
 *
 * `x` / `y` place each node on a schematic 0–100 map of the Sultanate (north
 * coast at the top, Salalah bottom-left, Sur on the eastern tip) so screens can
 * draw the corridor map without a tile server. Distances are road kilometres;
 * hours are typical loaded-truck driving times.
 */
import { omr } from '@/core/money';
import type { Baisa } from '@/core/types';
import type { Location, RouteLeg, RouteResult, VehicleDocumentType } from './types';

/** Corridor nodes, roughly north-east to south-west. The order also fixes how a corridor is named. */
export const LOCATIONS: readonly Location[] = [
  {
    id: 'sur',
    name_ar: 'صور',
    name_en: 'Sur',
    kind: 'city',
    region_ar: 'جنوب الشرقية',
    region_en: 'South Al Sharqiyah',
    x: 94,
    y: 39,
    lat: 22.567,
    lng: 59.529,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'muscat',
    name_ar: 'مسقط (الرسيل اللوجستية)',
    name_en: 'Muscat (Rusayl logistics)',
    kind: 'city',
    region_ar: 'مسقط',
    region_en: 'Muscat',
    x: 79,
    y: 29,
    lat: 23.56,
    lng: 58.22,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'khazaen',
    name_ar: 'مدينة خزائن الاقتصادية',
    name_en: 'Khazaen Economic City',
    kind: 'free_zone',
    region_ar: 'جنوب الباطنة',
    region_en: 'South Al Batinah',
    x: 72,
    y: 25,
    lat: 23.63,
    lng: 57.87,
    gatePass: 'industrial_gate_pass',
    gateFee: omr(2),
  },
  {
    id: 'sohar',
    name_ar: 'ميناء صحار والمنطقة الحرة',
    name_en: 'Sohar Port & Freezone',
    kind: 'port',
    region_ar: 'شمال الباطنة',
    region_en: 'North Al Batinah',
    x: 59,
    y: 19,
    lat: 24.5,
    lng: 56.62,
    gatePass: 'gate_pass_sohar',
    gateFee: omr(5),
  },
  {
    id: 'khatmat_malaha',
    name_ar: 'منفذ خطمة ملاحة',
    name_en: 'Khatmat Malaha border',
    kind: 'border',
    region_ar: 'الإمارات العربية المتحدة',
    region_en: 'United Arab Emirates',
    x: 58,
    y: 11,
    lat: 24.97,
    lng: 56.37,
    gatePass: null,
    gateFee: omr(12),
  },
  {
    id: 'al_wajajah',
    name_ar: 'منفذ الوجاجة',
    name_en: 'Al Wajajah border (Hatta)',
    kind: 'border',
    region_ar: 'الإمارات العربية المتحدة',
    region_en: 'United Arab Emirates',
    x: 51,
    y: 14,
    lat: 24.8,
    lng: 56.15,
    gatePass: null,
    gateFee: omr(12),
  },
  {
    id: 'buraimi',
    name_ar: 'البريمي',
    name_en: 'Al Buraimi',
    kind: 'city',
    region_ar: 'البريمي',
    region_en: 'Al Buraimi',
    x: 47,
    y: 21,
    lat: 24.25,
    lng: 55.79,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'hafeet',
    name_ar: 'منفذ حفيت',
    name_en: 'Hafeet border (Al Ain)',
    kind: 'border',
    region_ar: 'الإمارات العربية المتحدة',
    region_en: 'United Arab Emirates',
    x: 43,
    y: 28,
    lat: 24.03,
    lng: 55.83,
    gatePass: null,
    gateFee: omr(12),
  },
  {
    id: 'ibri',
    name_ar: 'عبري',
    name_en: 'Ibri',
    kind: 'city',
    region_ar: 'الظاهرة',
    region_en: 'Ad Dhahirah',
    x: 57,
    y: 33,
    lat: 23.23,
    lng: 56.52,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'rub_al_khali',
    name_ar: 'منفذ الربع الخالي',
    name_en: "Rub' al Khali border",
    kind: 'border',
    region_ar: 'المملكة العربية السعودية',
    region_en: 'Kingdom of Saudi Arabia',
    x: 40,
    y: 44,
    lat: 22.1,
    lng: 55.4,
    gatePass: null,
    gateFee: omr(20),
  },
  {
    id: 'nizwa',
    name_ar: 'نزوى',
    name_en: 'Nizwa',
    kind: 'city',
    region_ar: 'الداخلية',
    region_en: 'Ad Dakhiliyah',
    x: 69,
    y: 35,
    lat: 22.93,
    lng: 57.53,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'ibra',
    name_ar: 'إبراء',
    name_en: 'Ibra',
    kind: 'city',
    region_ar: 'شمال الشرقية',
    region_en: 'North Al Sharqiyah',
    x: 83,
    y: 37,
    lat: 22.69,
    lng: 58.53,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'sinaw',
    name_ar: 'سناو',
    name_en: 'Sinaw',
    kind: 'city',
    region_ar: 'شمال الشرقية',
    region_en: 'North Al Sharqiyah',
    x: 77,
    y: 43,
    lat: 22.5,
    lng: 58.03,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'adam',
    name_ar: 'أدم',
    name_en: 'Adam',
    kind: 'city',
    region_ar: 'الداخلية',
    region_en: 'Ad Dakhiliyah',
    x: 68,
    y: 44,
    lat: 22.38,
    lng: 57.53,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'haima',
    name_ar: 'هيماء',
    name_en: 'Haima',
    kind: 'city',
    region_ar: 'الوسطى',
    region_en: 'Al Wusta',
    x: 55,
    y: 65,
    lat: 19.96,
    lng: 56.28,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'duqm',
    name_ar: 'ميناء الدقم (المنطقة الاقتصادية الخاصة)',
    name_en: 'Duqm Port (SEZAD)',
    kind: 'port',
    region_ar: 'الوسطى',
    region_en: 'Al Wusta',
    x: 72,
    y: 68,
    lat: 19.67,
    lng: 57.7,
    gatePass: 'gate_pass_duqm',
    gateFee: omr(5),
  },
  {
    id: 'thumrait',
    name_ar: 'ثمريت',
    name_en: 'Thumrait',
    kind: 'city',
    region_ar: 'ظفار',
    region_en: 'Dhofar',
    x: 28,
    y: 86,
    lat: 17.67,
    lng: 54.03,
    gatePass: null,
    gateFee: 0,
  },
  {
    id: 'salalah',
    name_ar: 'ميناء صلالة',
    name_en: 'Salalah Port',
    kind: 'port',
    region_ar: 'ظفار',
    region_en: 'Dhofar',
    x: 27,
    y: 95,
    lat: 16.95,
    lng: 54.0,
    gatePass: 'gate_pass_salalah',
    gateFee: omr(5),
  },
  {
    id: 'al_mazyunah',
    name_ar: 'منفذ المزيونة',
    name_en: 'Al Mazyunah border',
    kind: 'border',
    region_ar: 'الجمهورية اليمنية',
    region_en: 'Republic of Yemen',
    x: 10,
    y: 85,
    lat: 17.84,
    lng: 52.67,
    gatePass: null,
    gateFee: omr(15),
  },
];

/** Road legs between directly connected nodes. */
export const ROUTES: readonly RouteLeg[] = [
  // Sharqiyah
  { a: 'muscat', b: 'sur', km: 215, hours: 2.9 }, // coastal highway via Quriyat
  { a: 'muscat', b: 'ibra', km: 140, hours: 1.9 },
  { a: 'ibra', b: 'sur', km: 170, hours: 2.3 },
  { a: 'ibra', b: 'sinaw', km: 65, hours: 0.9 },
  { a: 'ibra', b: 'nizwa', km: 150, hours: 2.0 },
  // Batinah and the northern borders
  { a: 'muscat', b: 'khazaen', km: 50, hours: 0.7 },
  { a: 'khazaen', b: 'sohar', km: 165, hours: 2.1 },
  { a: 'sohar', b: 'khatmat_malaha', km: 70, hours: 1.0 },
  { a: 'sohar', b: 'al_wajajah', km: 85, hours: 1.3 },
  { a: 'sohar', b: 'buraimi', km: 105, hours: 1.5 },
  { a: 'buraimi', b: 'hafeet', km: 35, hours: 0.6 },
  // Dhahirah and the interior
  { a: 'buraimi', b: 'ibri', km: 130, hours: 1.7 },
  { a: 'ibri', b: 'rub_al_khali', km: 160, hours: 2.0 },
  { a: 'ibri', b: 'nizwa', km: 140, hours: 1.9 },
  { a: 'muscat', b: 'nizwa', km: 140, hours: 1.8 },
  { a: 'muscat', b: 'sinaw', km: 160, hours: 2.1 },
  { a: 'nizwa', b: 'adam', km: 75, hours: 1.0 },
  { a: 'sinaw', b: 'adam', km: 95, hours: 1.2 },
  // Al Wusta and Dhofar
  { a: 'sinaw', b: 'duqm', km: 350, hours: 4.4 },
  { a: 'adam', b: 'haima', km: 345, hours: 4.1 },
  { a: 'haima', b: 'duqm', km: 190, hours: 2.4 },
  { a: 'haima', b: 'thumrait', km: 415, hours: 5.0 },
  { a: 'thumrait', b: 'salalah', km: 80, hours: 1.3 },
  { a: 'thumrait', b: 'al_mazyunah', km: 240, hours: 3.1 },
];

const locationIndex = new Map(LOCATIONS.map((location, index) => [location.id, { location, index }]));

/** A corridor node by id. */
export function getLocation(id: string | null | undefined): Location | undefined {
  return id ? locationIndex.get(id)?.location : undefined;
}

/** Position of a node in `LOCATIONS` (used for stable corridor ordering); `-1` when unknown. */
export function locationOrder(id: string): number {
  return locationIndex.get(id)?.index ?? -1;
}

const adjacency = new Map<string, { to: string; km: number; hours: number }[]>();
for (const leg of ROUTES) {
  for (const [from, to] of [
    [leg.a, leg.b],
    [leg.b, leg.a],
  ] as const) {
    const list = adjacency.get(from);
    if (list) list.push({ to, km: leg.km, hours: leg.hours });
    else adjacency.set(from, [{ to, km: leg.km, hours: leg.hours }]);
  }
}

const routeCache = new Map<string, RouteResult | null>();

/**
 * Shortest road route (by km) between two nodes over the route table.
 * Returns `null` when either node is unknown or they are not connected;
 * a node to itself is a zero-length route.
 */
export function routeBetween(fromId: string, toId: string): RouteResult | null {
  if (!locationIndex.has(fromId) || !locationIndex.has(toId)) return null;
  if (fromId === toId) return { km: 0, hours: 0, path: [fromId] };
  const key = `${fromId}>${toId}`;
  const cached = routeCache.get(key);
  if (cached !== undefined) return cached ? { ...cached, path: [...cached.path] } : null;

  // Dijkstra — the network is a few dozen nodes, so a linear scan for the next node is enough.
  const best = new Map<string, { km: number; hours: number; previous: string | null }>([
    [fromId, { km: 0, hours: 0, previous: null }],
  ]);
  const settled = new Set<string>();
  for (;;) {
    let current: string | null = null;
    let currentKm = Infinity;
    for (const [id, entry] of best) {
      if (!settled.has(id) && entry.km < currentKm) {
        current = id;
        currentKm = entry.km;
      }
    }
    if (current === null || current === toId) break;
    settled.add(current);
    const here = best.get(current)!;
    for (const edge of adjacency.get(current) ?? []) {
      const km = here.km + edge.km;
      const known = best.get(edge.to);
      if (!known || km < known.km) best.set(edge.to, { km, hours: here.hours + edge.hours, previous: current });
    }
  }

  const target = best.get(toId);
  let result: RouteResult | null = null;
  if (target) {
    const path: string[] = [];
    for (let id: string | null = toId; id; id = best.get(id)?.previous ?? null) path.unshift(id);
    result = { km: target.km, hours: Math.round(target.hours * 10) / 10, path };
  }
  routeCache.set(key, result);
  return result ? { ...result, path: [...result.path] } : null;
}

/** Shortest road distance in km, or `null` when no route exists. Defaults a trip's distance. */
export function routeDistance(fromId: string, toId: string): number | null {
  return routeBetween(fromId, toId)?.km ?? null;
}

/** Typical driving time in hours along the shortest route, or `null` when no route exists. */
export function routeHours(fromId: string, toId: string): number | null {
  return routeBetween(fromId, toId)?.hours ?? null;
}

/** Node ids along the shortest route (empty when no route exists) — for drawing a trip on the corridor map. */
export function routePath(fromId: string, toId: string): string[] {
  return routeBetween(fromId, toId)?.path ?? [];
}

/** Sum of the typical gate / port / border fees at the origin and the destination. */
export function defaultGateFees(originId: string, destinationId: string): Baisa {
  return (getLocation(originId)?.gateFee ?? 0) + (getLocation(destinationId)?.gateFee ?? 0);
}

/** Gated nodes a trip calls at (origin and destination) with the vehicle gate pass each one requires. */
export function gatedStops(originId: string, destinationId: string): { locationId: string; documentType: VehicleDocumentType }[] {
  const stops: { locationId: string; documentType: VehicleDocumentType }[] = [];
  for (const id of originId === destinationId ? [originId] : [originId, destinationId]) {
    const pass = getLocation(id)?.gatePass;
    if (pass) stops.push({ locationId: id, documentType: pass });
  }
  return stops;
}

/** Direction-independent corridor of a route: Muscat → Sur and Sur → Muscat share one key. */
export function corridorOf(originId: string, destinationId: string): { key: string; aId: string; bId: string } {
  const [aId, bId] =
    locationOrder(originId) <= locationOrder(destinationId) ? [originId, destinationId] : [destinationId, originId];
  return { key: `${aId}~${bId}`, aId, bId };
}

/** Bilingual corridor name, e.g. `Sur – Muscat (Rusayl logistics)`. */
export function corridorName(originId: string, destinationId: string): { name_ar: string; name_en: string } {
  const { aId, bId } = corridorOf(originId, destinationId);
  const a = getLocation(aId);
  const b = getLocation(bId);
  return {
    name_ar: `${a?.name_ar ?? aId} – ${b?.name_ar ?? bId}`,
    name_en: `${a?.name_en ?? aId} – ${b?.name_en ?? bId}`,
  };
}
