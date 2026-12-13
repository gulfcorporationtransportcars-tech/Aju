/**
 * Fuel fill-up logs: every fill with the consumption it measures, the
 * period's spend, and which trucks burn more than the fleet average.
 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Droplets, Fuel, Gauge, Plus, Tag, TriangleAlert } from 'lucide-react';
import { BarChart, ChartCard, chartTable, formatAxisOMR, type ChartDatum, type ChartSeries } from '@/core/charts';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Button, Combobox, EmptyState, Field, Money, PageHeader, StatTile } from '@/core/ui';
import { useLogistics, useLogisticsQuery } from '@/sectors/logistics/data';
import { FuelTable, useFuelActions } from './components/FuelTable';
import { PeriodFilter } from './components/PeriodFilter';
import { useFleetPermissions, usePeriodFilter } from './hooks';
import { buildFuelReport, monthlyFuelSpend } from './lib';
import { m } from './messages';

export default function FuelPage() {
  const { tr, L, num, money, month } = useI18n();
  const [params, setParams] = useSearchParams();
  const { canManage } = useFleetPermissions();
  const fuel = useFuelActions();
  const filter = usePeriodFilter('last_90');
  useDocumentTitle(tr(m.fuelTitle));

  const vehicles = useLogistics((state) => state.vehicles);
  const trucks = useMemo(() => vehicles.filter((vehicle) => vehicle.kind === 'truck'), [vehicles]);
  const requested = params.get('vehicle');
  const vehicleId = trucks.some((truck) => truck.id === requested) ? requested : null;
  const setVehicle = (id: string | null) => setParams(id ? { vehicle: id } : {}, { replace: true });

  const { period } = filter;
  const report = useLogisticsQuery((data) => buildFuelReport(data, period, vehicleId), [period, vehicleId]);
  const fleetAverage = report.efficiency.averageKmPerLitre;
  const alertTrucks = vehicleId ? report.efficiency.alertVehicleIds.filter((id) => id === vehicleId).length : report.efficiency.alertVehicleIds.length;

  /* --------------------------------- charts ---------------------------------- */
  const spendSeries = useMemo<ChartSeries[]>(() => [{ id: 'net', label: tr(m.seriesFuelSpend), color: 'accent' }], [tr]);
  const spendData = useMemo<ChartDatum[]>(
    () => monthlyFuelSpend(report.rows).map((entry) => ({ key: entry.month, label: month(entry.month), values: { net: entry.net } })),
    [report.rows, month],
  );

  // One bar per truck with a measured consumption in the period; a truck below the fleet average takes the warning colour.
  const kmplSeries = useMemo<ChartSeries[]>(
    () => [
      { id: 'ok', label: tr(m.seriesAtOrAbove), color: 'accent' },
      { id: 'below', label: tr(m.seriesBelow), color: 'warn' },
    ],
    [tr],
  );
  const kmplData = useMemo<ChartDatum[]>(() => {
    const byId = new Map(trucks.map((truck) => [truck.id, truck]));
    return report.efficiency.vehicles
      .filter((entry) => entry.averageKmPerLitre !== null && byId.has(entry.vehicleId))
      .sort((a, b) => (a.averageKmPerLitre ?? 0) - (b.averageKmPerLitre ?? 0))
      .map((entry) => {
        const truck = byId.get(entry.vehicleId)!;
        const value = Math.round((entry.averageKmPerLitre ?? 0) * 100) / 100;
        const below = fleetAverage !== null && (entry.averageKmPerLitre ?? 0) < fleetAverage;
        const values: Record<string, number> = below ? { below: value } : { ok: value };
        return { key: truck.id, label: `${truck.code}  ${L(truck, 'plate')}`, values };
      });
  }, [report.efficiency.vehicles, trucks, fleetAverage, L]);
  const kmpl = (value: number) => num(value, 2);

  const today = todayISO();
  const empty = report.rows.length === 0;

  return (
    <>
      <PageHeader
        title={tr(m.fuelTitle)}
        subtitle={tr(m.fuelSubtitle)}
        actions={
          canManage ? (
            <Button variant="primary" icon={Plus} onClick={() => fuel.record(vehicleId ?? undefined)}>
              {tr(m.recordFillUp)}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 flex flex-wrap items-end gap-3">
        <PeriodFilter filter={filter} />
        <Field label={tr(m.fuelFilterTruck)} className="w-full sm:w-72">
          <Combobox
            options={trucks.map((truck) => ({ value: truck.id, label: `${L(truck, 'plate')}  ${L(truck)}`, hint: truck.code }))}
            value={vehicleId}
            onChange={setVehicle}
            placeholder={tr(m.allTrucks)}
            clearable
          />
        </Field>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          label={tr(m.tileFuelNet)}
          value={<Money value={report.totals.net} />}
          hint={tr(m.tileFuelNetHint, { amount: money(report.totals.gross) })}
          icon={Fuel}
        />
        <StatTile label={tr(m.tileLitres)} value={num(report.totals.litres, 0)} hint={tr(m.tileLitresHint, { n: report.rows.length })} icon={Droplets} />
        <StatTile label={tr(m.tilePrice)} value={report.totals.pricePerLitre !== null ? <Money value={report.totals.pricePerLitre} /> : '—'} icon={Tag} />
        <StatTile
          label={tr(m.tileAvgKmpl)}
          value={report.totals.averageKmPerLitre !== null ? tr(m.kmPerLitreValue, { n: num(report.totals.averageKmPerLitre, 2) }) : '—'}
          hint={tr(m.tileAvgKmplHint)}
          icon={Gauge}
        />
        <StatTile
          className="col-span-2 md:col-span-1"
          label={tr(m.tileAlerts)}
          value={alertTrucks}
          hint={tr(m.tileAlertsHint, { n: report.totals.alerts })}
          icon={alertTrucks > 0 ? TriangleAlert : undefined}
          tone={alertTrucks > 0 ? 'warn' : 'good'}
        />
      </div>

      {empty ? null : (
        <div className={vehicleId ? 'mb-5' : 'mb-5 grid gap-4 xl:grid-cols-2'}>
          <ChartCard
            title={tr(m.monthlySpendTitle)}
            subtitle={`${tr(m.monthlySpendSubtitle)} (${filter.label})`}
            table={chartTable(spendData, spendSeries, { categoryHeader: tr(m.monthHeader), format: money })}
          >
            <BarChart data={spendData} series={spendSeries} valueFormat={formatAxisOMR} tooltipFormat={money} showValues height={vehicleId ? 280 : Math.max(280, kmplData.length * 32 + 30)} ariaLabel={tr(m.monthlySpendAria)} />
          </ChartCard>
          {vehicleId ? null : (
          <ChartCard
            title={tr(m.kmplByTruckTitle)}
            subtitle={fleetAverage !== null ? `${tr(m.kmplByTruckSubtitle, { avg: num(fleetAverage, 2) })} (${filter.label})` : filter.label}
            legend={kmplSeries}
            table={chartTable(kmplData, kmplSeries, { categoryHeader: tr(m.truckHeader), format: kmpl })}
          >
            <BarChart
              data={kmplData}
              series={kmplSeries}
              mode="stacked"
              orientation="horizontal"
              valueFormat={(value) => num(value, 1)}
              tooltipFormat={kmpl}
              showValues
              ariaLabel={tr(m.kmplByTruckAria)}
            />
          </ChartCard>
          )}
        </div>
      )}

      <FuelTable
        rows={report.rows}
        actions={fuel}
        canManage={canManage}
        showVehicle
        csvName={`fuel-logs-${today}`}
        pageSize={20}
        empty={
          <EmptyState
            icon={Fuel}
            title={tr(m.noFuelTitle)}
            description={tr(canManage ? m.noFuelBody : m.noFuelBodyReadOnly)}
            action={
              canManage ? (
                <Button variant="primary" icon={Plus} onClick={() => fuel.record(vehicleId ?? undefined)}>
                  {tr(m.recordFillUp)}
                </Button>
              ) : undefined
            }
          />
        }
      />

      {fuel.dialogs}
    </>
  );
}
