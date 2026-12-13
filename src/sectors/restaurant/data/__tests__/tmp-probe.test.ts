import { it } from 'vitest';
import { buildRestaurantSeed, lowStockIngredients } from '..';
it('probe', () => {
  const d = buildRestaurantSeed(Date.parse('2026-12-13T05:40:00Z')).data;
  const low = lowStockIngredients(d, undefined, '2026-12-13');
  for (const row of low) {
    const last = d.restocks.filter((r) => r.lines.some((l) => l.ingredientId === row.id)).map((r) => r.number);
    console.log('LOW', row.id, last.join(','));
  }
  const eggs = d.stock.find((s) => s.ingredientId.includes('egg'))!;
  console.log('EGGS', JSON.stringify(eggs.batches));
  console.log('RST', d.restocks.map((r) => `${r.number} ${r.date} ${r.lines.map((l) => l.ingredientId).join('/')}`).join('\n'));
});
