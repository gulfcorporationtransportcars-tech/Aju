/** Vehicle file, fuel: the truck's fill-ups with km/L per fill, a consumption chart against its average, and efficiency alerts. */
import { useMemo } from 'react';
import { Droplets, Fuel, Gauge, Plus, TriangleAlert } from 'lucide-react';
import { ChartCard, chartTable, LineChart, type ChartDatum, type ChartSeries } from '@/core/charts';
import { ltr, useI18n } from '@/core/i18n';
import { Alert, Button, EmptyState, Money, Panel, StatTile } from '@/core/ui';
import { ALL_TIME, useLogisticsQuery, type Vehicle } from '@/sectors/logistics/data';
import { FuelTable, type FuelActions } from '../components/FuelTable';
import { buildFuelReport, dayMonth } from '../lib';
import { m } from '../messages';

export function FuelTab({ vehicle, canManage, fuel }: { vehicle: Vehicle; canManage: boolean; fuel: FuelActions }) {
  const { tr, num, pct, date, money } = useI18n();
  const report = useLogisticsQuery((data) => buildFuelReport(data, ALL_TIME, vehicle.id), [vehicle.id]);
  const summary = report.efficiency.vehicles.find((entry) => entry.vehicleId === vehicle.id);
  const average = summary?.averageKmPerLitre ?? null;
  const latest = summary?.latest ?? null;

  const series = useMemo<ChartSeries[]>(
    () => [
      { id: 'kmpl', label: tr(m.seriesThisFill), color: 'accent' },
      { id: 'average', label: tr(m.seriesTruckAverage), color: 'neutral' },
    ],
    [tr],
  );
  const chartData = useMemo<ChartDatum[]>(() => {
    if (!summary || average === null) return [];
    // The last 24 measured fills keep the chart readable on a phone.
    return summary.fills
      .filter((fill) => fill.kmPerLitre !== null)
      .slice(-24)
      .map((fill) => ({ key: fill.log.id, label: dayMonth(fill.log.date), values: { kmpl: Math.round((fill.kmPerLitre ?? 0) * 100) / 100, average: Math.round(average * 100) / 100 } }));
  }, [summary, average]);
  const lowest = chartData.reduce((min, datum) => Math.min(min, datum.values.kmpl ?? min, datum.values.average ?? min), Number.POSITIVE_INFINITY);
  const kmpl = (value: number) => num(value, 2);

  return (
    <div className="flex flex-col gap-4">
      {summary?.hasActiveAlert && latest && latest.kmPerLitre !== null && latest.trailingAverage !== null ? (
        <Alert tone="warn" title={tr(m.fuelActiveAlertTitle)}>
          {tr(m.fuelActiveAlertBody, { kmpl: num(latest.kmPerLitre, 2), pct: ltr(pct(latest.dropPct ?? 0, 0)), average: num(latest.trailingAverage, 2) })}
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label={tr(m.tileAvgKmpl)}
          value={average !== null ? tr(m.kmPerLitreValue, { n: num(average, 2) }) : '—'}
          hint={tr(m.tileAvgKmplHint)}
          icon={Gauge}
        />
        <StatTile label={tr(m.tileLitres)} value={num(report.totals.litres, 0)} hint={tr(m.tileLitresHint, { n: report.rows.length })} icon={Droplets} />
        <StatTile label={tr(m.tileFuelNet)} value={<Money value={report.totals.net} />} hint={tr(m.tileFuelNetHint, { amount: money(report.totals.gross) })} icon={Fuel} />
        <StatTile
          label={tr(m.tileFlaggedFills)}
          value={report.totals.alerts}
          hint={latest && latest.kmPerLitre !== null ? tr(m.latestFillHint, { n: tr(m.kmPerLitreValue, { n: num(latest.kmPerLitre, 2) }) }) : undefined}
          icon={report.totals.alerts > 0 ? TriangleAlert : undefined}
          tone={summary?.hasActiveAlert ? 'warn' : report.totals.alerts > 0 ? 'neutral' : 'good'}
        />
      </div>

      {chartData.length >= 2 ? (
        <ChartCard
          title={tr(m.kmplChartTitle)}
          subtitle={tr(m.kmplChartSubtitle)}
          legend={series}
          table={chartTable(
            summary!.fills.filter((fill) => fill.kmPerLitre !== null).map((fill) => ({ key: fill.log.id, label: date(fill.log.date), values: { kmpl: fill.kmPerLitre ?? 0, average: average ?? 0 } })),
            series,
            { categoryHeader: tr(m.fillHeader), format: kmpl },
          )}
        >
          <LineChart
            data={chartData}
            series={series}
            height={240}
            yMin={Number.isFinite(lowest) ? Math.max(0, Math.floor(lowest - 0.5)) : 0}
            valueFormat={(value) => num(value, 1)}
            tooltipFormat={kmpl}
            endLabels={false}
            ariaLabel={tr(m.kmplChartAria)}
          />
        </ChartCard>
      ) : null}

      <Panel
        title={tr(m.fuelTabTitle)}
        padding="none"
        actions={
          canManage ? (
            <Button size="sm" icon={Plus} onClick={() => fuel.record(vehicle.id)}>
              {tr(m.recordFillUp)}
            </Button>
          ) : undefined
        }
      >
        <FuelTable
          bare
          rows={report.rows}
          actions={fuel}
          canManage={canManage}
          csvName={`fuel-${vehicle.code}`}
          empty={
            <EmptyState
              icon={Fuel}
              title={tr(m.fuelTabEmptyTitle)}
              description={canManage ? tr(m.fuelTabEmptyBody) : undefined}
              action={
                canManage ? (
                  <Button variant="primary" icon={Plus} onClick={() => fuel.record(vehicle.id)}>
                    {tr(m.recordFillUp)}
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </Panel>
    </div>
  );
}
