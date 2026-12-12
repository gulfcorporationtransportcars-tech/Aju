import { describe, expect, it } from 'vitest';
import { returnPath } from '../returnPath';

describe('returnPath', () => {
  it('opens the workspace home when nothing was remembered', () => {
    expect(returnPath(null, '/logistics')).toBe('/logistics');
    expect(returnPath(undefined, '/logistics')).toBe('/logistics');
    expect(returnPath({}, '/logistics')).toBe('/logistics');
    expect(returnPath('/logistics/trips', '/logistics')).toBe('/logistics');
    expect(returnPath({ from: 42 }, '/logistics')).toBe('/logistics');
  });

  it('returns to a page inside the workspace, with its query and fragment', () => {
    expect(returnPath({ from: '/logistics' }, '/logistics')).toBe('/logistics');
    expect(returnPath({ from: '/logistics/trips/42' }, '/logistics')).toBe('/logistics/trips/42');
    expect(returnPath({ from: '/logistics/trips?status=late#costs' }, '/logistics')).toBe('/logistics/trips?status=late#costs');
    expect(returnPath({ from: '/logistics?tab=fleet' }, '/logistics')).toBe('/logistics?tab=fleet');
    // The router matches addresses without regard to case.
    expect(returnPath({ from: '/Logistics/Trips' }, '/logistics')).toBe('/Logistics/Trips');
  });

  it('ignores an address outside the workspace', () => {
    expect(returnPath({ from: '/construction/projects' }, '/logistics')).toBe('/logistics');
    expect(returnPath({ from: '/logistics-archive' }, '/logistics')).toBe('/logistics');
    expect(returnPath({ from: '/group' }, '/restaurants-cafe')).toBe('/restaurants-cafe');
    expect(returnPath({ from: '//evil.example/logistics' }, '/logistics')).toBe('/logistics');
    expect(returnPath({ from: 'https://evil.example/logistics/' }, '/logistics')).toBe('/logistics');
    expect(returnPath({ from: '/?next=/logistics/trips' }, '/logistics')).toBe('/logistics');
  });
});
