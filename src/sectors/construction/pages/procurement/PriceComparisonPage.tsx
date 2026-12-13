/**
 * Supplier price comparison — `price-comparison`. One item (`?sku=<id>`, with `&unit=` and `&qty=`) compared
 * across suppliers, or a basket of items (`?mode=basket&basket=<skuId>:<qty>,…`) priced per supplier with the
 * cheapest single source and the cheapest split.
 */
import { Scale, ShoppingBasket } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PageHeader, Tabs, type TabItem } from '@/core/ui';
import { BasketComparison } from './comparison/BasketComparison';
import { SingleComparison } from './comparison/SingleComparison';
import { useUrlState } from './hooks';

const t = defineMessages({
  title: { en: 'Supplier price comparison', ar: 'مقارنة أسعار المورّدين' },
  subtitle: {
    en: 'See who offers the lowest cost and the quickest delivery before raising a purchase order. Prices come from the suppliers’ price lists.',
    ar: 'اعرف من يقدّم أقل تكلفة وأسرع توريد قبل إنشاء أمر الشراء. الأسعار مأخوذة من قوائم أسعار المورّدين.',
  },
  modes: { en: 'What to compare', ar: 'نوع المقارنة' },
  single: { en: 'One item', ar: 'صنف واحد' },
  basket: { en: 'Basket of items', ar: 'سلة أصناف' },
});

type Mode = 'single' | 'basket';

export default function PriceComparisonPage() {
  const { tr } = useI18n();
  const [params, setUrl] = useUrlState();
  useDocumentTitle(tr(t.title));

  const mode: Mode = params.get('mode') === 'basket' ? 'basket' : 'single';
  const tabs: TabItem<Mode>[] = [
    { id: 'single', label: tr(t.single), icon: Scale, testId: 'compare-mode-single' },
    { id: 'basket', label: tr(t.basket), icon: ShoppingBasket, testId: 'compare-mode-basket' },
  ];

  return (
    <>
      <PageHeader title={tr(t.title)} subtitle={tr(t.subtitle)} />
      <Tabs tabs={tabs} value={mode} onChange={(id) => setUrl({ mode: id === 'basket' ? 'basket' : null })} label={tr(t.modes)} variant="pills" className="mb-4" />
      {mode === 'basket' ? <BasketComparison /> : <SingleComparison />}
    </>
  );
}
