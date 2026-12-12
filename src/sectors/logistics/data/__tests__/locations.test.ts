import { describe, expect, it } from 'vitest';
import {
  corridorName,
  corridorOf,
  defaultGateFees,
  gatedStops,
  getLocation,
  LOCATIONS,
  routeBetween,
  routeDistance,
  routeHours,
  routePath,
  ROUTES,
} from '..';
import { omr } from '@/core/money';

describe('corridor network', () => {
  it('contains every node the product names, with map coordinates inside the 0–100 box', () => {
    const required = ['sur', 'muscat', 'sohar', 'duqm', 'salalah', 'nizwa', 'ibra', 'buraimi', 'al_wajajah', 'khatmat_malaha', 'hafeet', 'rub_al_khali', 'al_mazyunah'];
    for (const id of required) expect(getLocation(id), id).toBeDefined();
    for (const location of LOCATIONS) {
      expect(location.x).toBeGreaterThanOrEqual(0);
      expect(location.x).toBeLessThanOrEqual(100);
      expect(location.y).toBeGreaterThanOrEqual(0);
      expect(location.y).toBeLessThanOrEqual(100);
      expect(location.name_ar).toMatch(/[؀-ۿ]/);
      expect(location.name_en).not.toMatch(/[؀-ۿ]/);
      expect(Number.isInteger(location.gateFee)).toBe(true);
    }
    expect(new Set(LOCATIONS.map((l) => l.id)).size).toBe(LOCATIONS.length);
  });

  it('places the nodes like the map of Oman', () => {
    const at = (id: string) => getLocation(id)!;
    // Sur is the eastern tip; Salalah is far south-west; the Batinah coast and the UAE borders are in the north.
    expect(at('sur').x).toBe(Math.max(...LOCATIONS.map((l) => l.x)));
    expect(at('salalah').y).toBe(Math.max(...LOCATIONS.map((l) => l.y)));
    expect(at('salalah').x).toBeLessThan(at('muscat').x);
    expect(at('sohar').y).toBeLessThan(at('muscat').y);
    expect(at('khatmat_malaha').y).toBeLessThan(at('sohar').y);
    expect(at('duqm').y).toBeGreaterThan(at('nizwa').y);
    expect(at('al_mazyunah').x).toBeLessThan(at('salalah').x);
  });

  it('classifies ports, free zones and the five border crossings', () => {
    expect(LOCATIONS.filter((l) => l.kind === 'border').map((l) => l.id).sort()).toEqual(
      ['al_mazyunah', 'al_wajajah', 'hafeet', 'khatmat_malaha', 'rub_al_khali'].sort(),
    );
    expect(getLocation('sohar')!.kind).toBe('port');
    expect(getLocation('duqm')!.gatePass).toBe('gate_pass_duqm');
    expect(getLocation('salalah')!.gatePass).toBe('gate_pass_salalah');
    expect(getLocation('khazaen')!.kind).toBe('free_zone');
    expect(getLocation('muscat')!.gatePass).toBeNull();
  });

  it('only connects known nodes with positive distances', () => {
    for (const leg of ROUTES) {
      expect(getLocation(leg.a), leg.a).toBeDefined();
      expect(getLocation(leg.b), leg.b).toBeDefined();
      expect(leg.km).toBeGreaterThan(0);
      expect(leg.hours).toBeGreaterThan(0);
    }
  });
});

describe('routeDistance', () => {
  it('returns the direct leg when there is one', () => {
    expect(routeDistance('muscat', 'sur')).toBe(215);
    expect(routeDistance('muscat', 'nizwa')).toBe(140);
    expect(routeDistance('sohar', 'buraimi')).toBe(105);
  });

  it('finds the shortest path over several legs', () => {
    // Muscat → Khazaen → Sohar
    expect(routeDistance('muscat', 'sohar')).toBe(50 + 165);
    // Sur → Muscat → Khazaen → Sohar beats going round through Ibra and Nizwa
    expect(routeDistance('sur', 'sohar')).toBe(215 + 50 + 165);
    // Muscat → Sinaw → Duqm (510) beats Muscat → Nizwa → Adam → Haima → Duqm (750)
    expect(routeDistance('muscat', 'duqm')).toBe(160 + 350);
    expect(routePath('muscat', 'duqm')).toEqual(['muscat', 'sinaw', 'duqm']);
    // Muscat → Nizwa → Adam → Haima → Thumrait → Salalah
    expect(routeDistance('muscat', 'salalah')).toBe(140 + 75 + 345 + 415 + 80);
    expect(routePath('muscat', 'salalah')).toEqual(['muscat', 'nizwa', 'adam', 'haima', 'thumrait', 'salalah']);
    expect(routeDistance('sohar', 'rub_al_khali')).toBe(105 + 130 + 160);
  });

  it('is symmetric and connects every pair of nodes', () => {
    for (const a of LOCATIONS) {
      for (const b of LOCATIONS) {
        const there = routeDistance(a.id, b.id);
        expect(there, `${a.id} → ${b.id}`).not.toBeNull();
        expect(there).toBe(routeDistance(b.id, a.id));
        if (a.id !== b.id) expect(there).toBeGreaterThan(0);
      }
    }
  });

  it('handles the same node, unknown nodes and driving hours', () => {
    expect(routeBetween('sur', 'sur')).toEqual({ km: 0, hours: 0, path: ['sur'] });
    expect(routeDistance('sur', 'atlantis')).toBeNull();
    expect(routeHours('nowhere', 'sur')).toBeNull();
    expect(routePath('nowhere', 'sur')).toEqual([]);
    expect(routeHours('muscat', 'sohar')).toBeCloseTo(2.8, 5);
  });

  it('does not let callers corrupt the cached route', () => {
    const first = routeBetween('muscat', 'salalah')!;
    first.path.push('tampered');
    expect(routePath('muscat', 'salalah')).toHaveLength(6);
  });
});

describe('gates and corridors', () => {
  it('defaults gate fees from the origin and the destination', () => {
    expect(defaultGateFees('muscat', 'sur')).toBe(0);
    expect(defaultGateFees('muscat', 'sohar')).toBe(omr(5));
    expect(defaultGateFees('sohar', 'al_wajajah')).toBe(omr(5) + omr(12));
    expect(defaultGateFees('sohar', 'duqm')).toBe(omr(10));
  });

  it('lists the gate pass each gated stop needs', () => {
    expect(gatedStops('muscat', 'sur')).toEqual([]);
    expect(gatedStops('sohar', 'muscat')).toEqual([{ locationId: 'sohar', documentType: 'gate_pass_sohar' }]);
    expect(gatedStops('sohar', 'duqm')).toEqual([
      { locationId: 'sohar', documentType: 'gate_pass_sohar' },
      { locationId: 'duqm', documentType: 'gate_pass_duqm' },
    ]);
  });

  it('treats both directions as one corridor', () => {
    expect(corridorOf('muscat', 'sur')).toEqual(corridorOf('sur', 'muscat'));
    expect(corridorOf('muscat', 'sur').key).toBe('sur~muscat');
    expect(corridorName('muscat', 'sur')).toEqual(corridorName('sur', 'muscat'));
    expect(corridorName('muscat', 'sur').name_en).toBe('Sur – Muscat (Rusayl logistics)');
  });
});
