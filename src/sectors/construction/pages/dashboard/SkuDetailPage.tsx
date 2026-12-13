/**
 * SKU file: master data and units, the stock card, the unit conversions calculator, the stock movement ledger
 * with links to the source documents, the 30-day stock chart, supplier offers and the latest sales and site
 * requisitions of the SKU. The address takes the SKU's id or its code (`catalog/CEM-OPC-50`).
 */
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeftRight, Ban, Pencil, Scale, SearchX } from 'lucide-react';
import { todayISO } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Badge, Button, EmptyState, KeyValue, LinkButton, Money, PageHeader, Panel } from '@/core/ui';
import {
  skuCategoryLabels,
  skuMovements,
  skuStockSeries,
  stockStatus,
  supplierPriceComparison,
  unitLabels,
  unitsOf,
  useConstruction,
  vocab,
  type Sku,
} from '@/sectors/construction/data';
import { MovementLedger } from './components/MovementLedger';
import { RecentRequisitions, RecentSales } from './components/RecentActivity';
import { SkuFormModal } from './components/SkuFormModal';
import { StockAdjustModal } from './components/StockAdjustModal';
import { StockCard } from './components/StockCard';
import { StockTrend } from './components/StockTrend';
import { SupplierOffers } from './components/SupplierOffers';
import { UnitCalculator } from './components/UnitCalculator';
import { StockStatusBadge } from './components/bits';
import { usePermissions } from './hooks';
import { qtyText, recentSkuRequisitions, recentSkuSales } from './lib';
import { m } from './messages';

export default function SkuDetailPage() {
  const { id = '' } = useParams();
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const sku = useMemo(() => {
    // The router hands the segment over decoded already.
    return data.skus.find((candidate) => candidate.id === id) ?? data.skus.find((candidate) => candidate.code.toUpperCase() === id.toUpperCase());
  }, [data.skus, id]);
  useDocumentTitle(sku ? `${sku.code} ${tr(vocab.catalog)}` : tr(m.skuNotFound));

  if (!sku) {
    return (
      <>
        <PageHeader title={tr(m.skuNotFound)} back={{ to: path('catalog'), label: tr(vocab.catalog) }} />
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState
            icon={SearchX}
            title={tr(m.skuNotFound)}
            description={tr(m.skuNotFoundBody)}
            action={
              <LinkButton to={path('catalog')} variant="primary">
                {tr(m.backToCatalog)}
              </LinkButton>
            }
          />
        </div>
      </>
    );
  }
  return <SkuFile sku={sku} />;
}

function SkuFile({ sku }: { sku: Sku }) {
  const { tr, L, lang, date, dateTime } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const { canManageCatalog, canAdjustStock, canSeeCost, opens } = usePermissions();
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const today = todayISO();

  const movements = useMemo(() => skuMovements(data, sku.id), [data, sku.id]);
  const series = useMemo(() => skuStockSeries(data, sku.id, 30, today), [data, sku.id, today]);
  const comparison = useMemo(() => (canSeeCost ? supplierPriceComparison(data, sku.id) : undefined), [data, sku.id, canSeeCost]);
  const sales = useMemo(() => recentSkuSales(data, sku.id), [data, sku.id]);
  const requisitions = useMemo(() => recentSkuRequisitions(data, sku.id), [data, sku.id]);

  const otherLang = lang === 'ar' ? 'en' : 'ar';
  const base = tr(unitLabels[sku.baseUnit]);
  const canCompare = opens('priceComparison');

  return (
    <>
      <PageHeader
        back={{ to: path('catalog'), label: tr(vocab.catalog) }}
        title={L(sku)}
        subtitle={
          <span lang={otherLang} dir={otherLang === 'ar' ? 'rtl' : 'ltr'} className="inline-block">
            {otherLang === 'ar' ? sku.name_ar : sku.name_en}
          </span>
        }
        meta={
          <>
            <span className="num font-medium text-ink" data-testid="sku-code-meta">
              {sku.code}
            </span>
            <span className="num">{sku.barcode}</span>
            <Badge>{tr(skuCategoryLabels[sku.category])}</Badge>
            <StockStatusBadge status={stockStatus(sku)} />
            {sku.active ? null : <Badge icon={Ban}>{tr(common.inactive)}</Badge>}
          </>
        }
        actions={
          <>
            {canCompare ? (
              <LinkButton to={path(`price-comparison?sku=${sku.id}`)} icon={Scale}>
                {tr(m.compareSuppliers)}
              </LinkButton>
            ) : null}
            {canAdjustStock ? (
              <Button icon={ArrowLeftRight} onClick={() => setAdjusting(true)} data-testid="adjust-stock">
                {tr(m.adjustStock)}
              </Button>
            ) : null}
            {canManageCatalog ? (
              <Button variant="primary" icon={Pencil} onClick={() => setEditing(true)} data-testid="edit-sku">
                {tr(m.editSku)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <div className="grid items-start gap-4 xl:grid-cols-12">
          <StockCard
            sku={sku}
            canSeeCost={canSeeCost}
            lastSupplier={canSeeCost ? comparison?.lastSupplier : undefined}
            className="xl:col-span-5"
          />
          <Panel title={tr(m.masterData)} className="xl:col-span-7">
            <div className="flex flex-col gap-5" data-testid="sku-master">
              <KeyValue
                columns={2}
                items={[
                  { label: tr(common.nameAr), value: <span lang="ar" dir="rtl" className="inline-block">{sku.name_ar}</span> },
                  { label: tr(common.nameEn), value: <span lang="en" dir="ltr" className="inline-block">{sku.name_en}</span> },
                  { label: tr(vocab.skuCode), value: <span className="num">{sku.code}</span> },
                  { label: tr(vocab.barcode), value: <span className="num">{sku.barcode}</span> },
                  { label: tr(common.category), value: tr(skuCategoryLabels[sku.category]) },
                  { label: tr(m.vatLabel), value: tr(sku.vatable ? m.vatable : m.zeroRated) },
                  {
                    label: tr(vocab.retailPrice),
                    value: (
                      <span className="whitespace-nowrap">
                        <Money value={sku.retailPrice} /> <span className="text-[13px] font-normal text-ink-2">{tr(m.perUnit, { unit: base })}</span>
                      </span>
                    ),
                  },
                  {
                    label: tr(vocab.wholesalePrice),
                    value: (
                      <span className="whitespace-nowrap">
                        <Money value={sku.wholesalePrice} /> <span className="text-[13px] font-normal text-ink-2">{tr(m.perUnit, { unit: base })}</span>
                      </span>
                    ),
                  },
                  { label: tr(common.status), value: tr(sku.active ? common.active : common.inactive) },
                  { label: tr(common.updatedAt), value: <span className="tabular">{dateTime(sku.updatedAt)}</span> },
                ]}
              />
              <section>
                <h3 className="text-sm font-semibold text-ink">{tr(m.unitsAndBarcodes)}</h3>
                <ul className="mt-2 divide-y divide-line rounded-lg border border-line" data-testid="sku-unit-table">
                  {unitsOf(sku).map((unit) => (
                    <li key={unit.unit} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-3 py-2 text-sm">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium text-ink">{tr(unitLabels[unit.unit])}</span>
                        {unit.unit === sku.baseUnit ? (
                          <Badge size="sm">{tr(m.baseUnitTag)}</Badge>
                        ) : (
                          <span className="text-[13px] text-ink-2">
                            {tr(m.unitEquals, { unit: tr(unitLabels[unit.unit]), factor: ltr(qtyText(unit.factor)), base })}
                          </span>
                        )}
                      </span>
                      <span className="num text-[13px] text-ink-2">{unit.barcode ?? '—'}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <p className="text-[13px] text-ink-2">
                {tr(common.createdAt)} <span className="tabular">{date(sku.createdAt, 'medium')}</span>
              </p>
            </div>
          </Panel>
        </div>

        <div className="grid items-start gap-4 xl:grid-cols-12">
          <UnitCalculator sku={sku} className="xl:col-span-7" />
          <StockTrend sku={sku} days={series} className="xl:col-span-5" />
        </div>

        <MovementLedger sku={sku} movements={movements} projects={data.projects} canSeeCost={canSeeCost} />

        {comparison ? <SupplierOffers sku={sku} comparison={comparison} canCompare={canCompare} /> : null}

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <RecentSales sku={sku} rows={sales} />
          <RecentRequisitions sku={sku} rows={requisitions} />
        </div>
      </div>

      {editing ? <SkuFormModal open onClose={() => setEditing(false)} sku={sku} canSeeCost={canSeeCost} /> : null}
      {adjusting ? <StockAdjustModal open onClose={() => setAdjusting(false)} skuId={sku.id} canSeeCost={canSeeCost} /> : null}
    </>
  );
}
