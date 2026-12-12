import { beforeEach, describe, expect, it } from 'vitest';
import { atOmanTime } from '@/core/date';
import { STORAGE_PREFIX } from '@/core/lib/persist';
import { addLine, buildRestaurantSeed, getRestaurant, kdsTickets, openOrder, persistedRestaurantState, revenueOf, sendToKitchen, useRestaurant, type Order, type PersistedRestaurantData } from '..';
import { must, resetAll } from './helpers';

const KEY = `${STORAGE_PREFIX}restaurant`;
const stored = (): { state: PersistedRestaurantData; version: number } => JSON.parse(window.localStorage.getItem(KEY)!);

describe('persistence', () => {
  beforeEach(resetAll);

  it('persists under the platform key at version 1, without the regenerated demo history', () => {
    const seed = buildRestaurantSeed(Date.parse(atOmanTime('2026-12-12', 11, 0))).data;
    useRestaurant.setState(seed, true);
    const saved = stored();
    expect(saved.version).toBe(1);
    expect(saved.state).not.toHaveProperty('seedHistory');
    expect(saved.state.seededOn).toBe('2026-12-12');
    expect(saved.state.orders).toHaveLength(seed.orders.length);
    expect(Object.keys(saved.state).sort()).toEqual(Object.keys(persistedRestaurantState(seed)).sort());
    expect(window.localStorage.getItem(KEY)!.length).toBeLessThan(1_000_000);
  });

  it('regenerates the demo history from the seed date when the stored state is loaded', async () => {
    const seed = buildRestaurantSeed(Date.parse(atOmanTime('2026-12-12', 11, 0))).data;
    useRestaurant.setState(seed, true);
    const period = { from: '2026-11-01', to: '2026-12-12' };
    const before = revenueOf(getRestaurant(), period);

    // What a reload does: start from nothing and hydrate from storage.
    useRestaurant.setState({ ...seed, orders: [], seedHistory: [] }, true);
    window.localStorage.setItem(KEY, JSON.stringify({ state: persistedRestaurantState(seed), version: 1 }));
    await useRestaurant.persist.rehydrate();

    expect(getRestaurant().seedHistory).toHaveLength(56);
    expect(getRestaurant().seedHistory).toEqual(seed.seedHistory);
    expect(getRestaurant().orders).toHaveLength(seed.orders.length);
    expect(revenueOf(getRestaurant(), period)).toEqual(before);
  });

  it('leaves a store without demo data without history', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ state: persistedRestaurantState(getRestaurant()), version: 1 }));
    await useRestaurant.persist.rehydrate();
    expect(getRestaurant().seededOn).toBeNull();
    expect(getRestaurant().seedHistory).toEqual([]);
    expect(getRestaurant().branches).toHaveLength(1);
  });

  it('shows a ticket sent from the POS window on the kitchen display window without a reload', async () => {
    expect(kdsTickets(getRestaurant(), 'kitchen')).toEqual([]);
    // Another window (the POS) fires an order and writes the shared storage …
    const order = must(openOrder({ mode: 'takeaway' }));
    must(addLine(order.id, { itemId: 'biryani', modifierOptionIds: ['opt_hot'] }));
    must(sendToKitchen(order.id));
    const fromPos = window.localStorage.getItem(KEY)!;
    // … while this window (the KDS) still holds the state from before.
    useRestaurant.setState({ orders: [] });
    expect(kdsTickets(getRestaurant(), 'kitchen')).toEqual([]);
    window.localStorage.setItem(KEY, fromPos);
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: fromPos }));
    await Promise.resolve();

    const tickets = kdsTickets(getRestaurant(), 'kitchen');
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ orderId: order.id, state: 'new' });
    expect((getRestaurant().orders as Order[])[0]!.lines[0]!.modifiers[0]!.name_en).toBe('Hot');
  });

  it('ignores storage events of other stores', async () => {
    const order = must(openOrder({ mode: 'takeaway' }));
    window.dispatchEvent(new StorageEvent('storage', { key: `${STORAGE_PREFIX}settings`, newValue: '{}' }));
    await Promise.resolve();
    expect(getRestaurant().orders.map((o) => o.id)).toEqual([order.id]);
  });
});
