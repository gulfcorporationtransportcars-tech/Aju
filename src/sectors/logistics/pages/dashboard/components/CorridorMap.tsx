/**
 * Corridor map: a schematic drawing of the Sultanate built from the corridor
 * nodes' `x, y`, the road legs between them and every trip on the road.
 *
 * The geography is never mirrored (the frame is laid out left-to-right in
 * both languages); names and the trip popover are localised. Node names and
 * waybill numbers are HTML laid over the SVG, placed by a small collision-
 * avoiding layout so the same code reads on a wide panel and on a phone.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import { Link } from 'react-router-dom';
import { Clock, X } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useClickOutside, useEscapeKey } from '@/core/lib/hooks';
import { buttonClasses, cn, IconButton } from '@/core/ui';
import { locationKind, LOCATIONS, ROUTES, terms, tripStatus, type LocationKind, type TripStatus } from '@/sectors/logistics/data';
import {
  createProjection,
  estimateTextWidth,
  layoutMarkers,
  lineObstacles,
  MAP_HUBS,
  MAP_LABEL_SIDES,
  MAP_NAMES,
  mapHeightFor,
  boxesOverlap,
  MUSANDAM_OUTLINE,
  OMAN_OUTLINE,
  placeLabels,
  roundedOutline,
  shortWaybill,
  tripPathNodes,
  type LabelPlacement,
  type LiveTrip,
  type MarkerLayout,
  type Obstacle,
  type Point,
} from '../lib';
import { m } from '../messages';
import { DelayedBadge, Plate, RouteLabel, TRIP_STATUS_ICON, TripStatusBadge } from './bits';

const MARKER_RADIUS = 12;
const POPOVER_WIDTH = 272;
const NARROW_BELOW = 520;

/** Solid marker colour per status: a status tone on the map, with the status icon inside. */
const MARKER_TONE: Partial<Record<TripStatus, string>> = {
  dispatched: 'bg-info text-surface',
  in_transit: 'bg-accent text-accent-fg',
  at_checkpoint: 'bg-warn text-surface',
};
const MARKER_STATUSES: readonly TripStatus[] = ['dispatched', 'in_transit', 'at_checkpoint'];
const KINDS: readonly LocationKind[] = ['city', 'port', 'free_zone', 'border'];

let canvas: CanvasRenderingContext2D | null | undefined;

/** Rendered width of a label; falls back to an estimate where a canvas is not available. */
function textWidth(text: string, fontSize: number, weight: number): number {
  if (canvas === undefined) {
    try {
      canvas = document.createElement('canvas').getContext('2d');
    } catch {
      canvas = null;
    }
  }
  if (!canvas) return estimateTextWidth(text, fontSize);
  canvas.font = `${weight} ${fontSize}px "IBM Plex Sans Arabic", sans-serif`;
  return Math.ceil(canvas.measureText(text).width);
}

/** The mark of a corridor node: a different outline per kind, so the kinds read without colour. */
function NodeShape({ kind }: { kind: LocationKind }) {
  if (kind === 'port') return <rect x={-4} y={-4} width={8} height={8} transform="rotate(45)" className="fill-ink-2 stroke-surface" strokeWidth={1} />;
  if (kind === 'border') return <path d="M0 -5.5 L5.5 4 L-5.5 4 Z" className="fill-surface stroke-ink-2" strokeWidth={1.5} strokeLinejoin="round" />;
  if (kind === 'free_zone') return <rect x={-4} y={-4} width={8} height={8} rx={1} className="fill-surface stroke-ink-2" strokeWidth={1.5} />;
  return <circle r={3.5} className="fill-surface stroke-ink-2" strokeWidth={1.5} />;
}

const toPoints = (points: readonly Point[]) => points.map((point) => `${point.x},${point.y}`).join(' ');

interface MapLayout {
  nodes: { id: string; kind: LocationKind; name: string; fullName: string; p: Point }[];
  legs: [Point, Point][];
  outline: string;
  musandam: string;
  nodeLabels: LabelPlacement[];
  markers: (MarkerLayout & { row: LiveTrip; path: Point[] })[];
  tripLabels: Map<string, LabelPlacement>;
  seas: { key: string; text: string; p: Point }[];
}

export interface CorridorMapProps {
  /** Trips on the road, as built by `buildLiveTrips`. */
  trips: readonly LiveTrip[];
}

export function CorridorMap({ trips }: CorridorMapProps) {
  const { tr, L, dir, dateTime, pct, duration } = useI18n();
  const { path } = useWorkspace();
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const popover = useRef<HTMLDivElement>(null);
  const [popoverHeight, setPopoverHeight] = useState(320);
  /** Set while focus is handed back to a marker, so that returning focus does not reopen its popover. */
  const returningFocus = useRef(false);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const update = () => setWidth(Math.floor(element.clientWidth));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Labels are measured with the interface font: lay the map out again once it has loaded.
  useEffect(() => {
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) setFontsLoaded(true);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const height = mapHeightFor(width);
  const narrow = width < NARROW_BELOW;

  const layout = useMemo<MapLayout | null>(() => {
    if (width <= 0) return null;
    const bounds = { width, height };
    const project = createProjection(width, height, narrow ? 14 : 20);
    const nodes = LOCATIONS.map((location) => ({
      id: location.id,
      kind: location.kind,
      name: MAP_NAMES[location.id] ? tr(MAP_NAMES[location.id]) : L(location),
      fullName: L(location),
      p: project(location),
    }));
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const legs = ROUTES.flatMap((leg): [Point, Point][] => {
      const a = byId.get(leg.a);
      const b = byId.get(leg.b);
      return a && b ? [[a.p, b.p]] : [];
    });

    const nodeBoxes: Obstacle[] = nodes.map((node) => ({ x: node.p.x - 6, y: node.p.y - 6, w: 12, h: 12 }));
    const lineBoxes = legs.flatMap(([a, b]) => lineObstacles(a, b));

    const drawn = trips.filter((row) => row.position !== null);
    const paths = new Map(drawn.map((row) => [row.trip.id, tripPathNodes(row.trip).map((location) => project(location))]));
    const placed = layoutMarkers(
      drawn.map((row) => ({ id: row.trip.id, position: project(row.position!), path: paths.get(row.trip.id) ?? [] })),
      bounds,
      { radius: MARKER_RADIUS },
    );
    const markers = placed.map((marker) => ({ ...marker, row: drawn.find((row) => row.trip.id === marker.id)!, path: paths.get(marker.id) ?? [] }));
    const markerBoxes: Obstacle[] = markers.map((marker) => ({
      x: marker.x - MARKER_RADIUS - 1,
      y: marker.y - MARKER_RADIUS - 1,
      w: MARKER_RADIUS * 2 + 2,
      h: MARKER_RADIUS * 2 + 2,
    }));

    // Node names: hubs and the ends of today's trips first; on a phone only those are named.
    const endpoints = new Set(trips.flatMap((row) => [row.trip.originId, row.trip.destinationId]));
    const important = (id: string) => MAP_HUBS.includes(id) || endpoints.has(id);
    const fontSize = narrow ? 10.5 : 11.5;
    const named = nodes.filter((node) => !narrow || important(node.id)).sort((a, b) => Number(important(b.id)) - Number(important(a.id)));
    const allNodeLabels = placeLabels(
      named.map((node) => ({
        id: node.id,
        cx: node.p.x,
        cy: node.p.y,
        w: textWidth(node.name, fontSize, 500) + 8,
        h: Math.round(fontSize + 6),
        gap: 8,
        prefer: MAP_LABEL_SIDES[node.id],
      })),
      [...nodeBoxes, ...markerBoxes, ...lineBoxes],
      bounds,
    );

    // Waybill numbers: in full where there is room, the running number alone where trucks are close together.
    const tripLabels = new Map(
      placeLabels(
        markers.map((marker) => {
          const extra = marker.row.delayed ? 30 : 14;
          const short = textWidth(shortWaybill(marker.row.trip.waybillNo), 11, 600) + extra;
          return {
            id: marker.id,
            cx: marker.x,
            cy: marker.y,
            w: narrow ? short : textWidth(marker.row.trip.waybillNo, 11, 600) + extra,
            h: 20,
            gap: MARKER_RADIUS + 4,
            prefer: ['E', 'W', 'N', 'S'] as const,
            compactW: narrow ? undefined : short,
          };
        }),
        [
          ...nodeBoxes,
          ...markerBoxes,
          ...allNodeLabels.map((label) => ({ x: label.x, y: label.y, w: label.w, h: label.h, weight: important(label.id) ? 1.5 : 0.3 })),
          ...lineBoxes.map((box) => ({ ...box, weight: 0.15 })),
        ],
        bounds,
      ).map((label) => [label.id, label]),
    );

    // A minor place gives up its name when it would sit under a truck or a waybill number.
    const tripBoxes = [...markerBoxes, ...tripLabels.values()];
    const nodeLabels = allNodeLabels.filter(
      (label) => important(label.id) || (label.overlap < 0.15 && !tripBoxes.some((box) => boxesOverlap(label, box))),
    );

    const seas = narrow
      ? []
      : [
          { key: 'sea-of-oman', text: tr(m.seaOfOman), p: project({ x: 87, y: 13 }) },
          { key: 'arabian-sea', text: tr(m.arabianSea), p: project({ x: 89, y: 73 }) },
          { key: 'uae', text: tr(m.countryUae), p: project({ x: 38, y: 13 }) },
          { key: 'ksa', text: tr(m.countryKsa), p: project({ x: 20, y: 50 }) },
          { key: 'yemen', text: tr(m.countryYemen), p: project({ x: 5.5, y: 96 }) },
        ];

    return {
      nodes,
      legs,
      outline: roundedOutline(
        OMAN_OUTLINE.map(([x, y]) => project({ x, y })),
        narrow ? 4 : 7,
      ),
      musandam: roundedOutline(
        MUSANDAM_OUTLINE.map(([x, y]) => project({ x, y })),
        3,
      ),
      nodeLabels,
      markers,
      tripLabels,
      seas,
    };
    // `fontsLoaded` re-runs the layout once label widths can be measured in the real font.
  }, [width, height, narrow, trips, tr, L, fontsLoaded]);

  const close = () => {
    window.clearTimeout(closeTimer.current);
    setActiveId(null);
    setPinned(false);
  };
  /** Close the popover and, when the keyboard was inside it, put focus back on its marker. */
  const dismiss = () => {
    const id = activeId;
    const inside = (document.activeElement as HTMLElement | null)?.closest('[data-map-popover]');
    close();
    if (id && inside) {
      returningFocus.current = true;
      buttons.current.get(id)?.focus();
      returningFocus.current = false;
    }
  };
  const show = (id: string) => {
    window.clearTimeout(closeTimer.current);
    if (pinned && activeId !== id) setPinned(false);
    setActiveId(id);
  };
  const scheduleClose = () => {
    if (pinned) return;
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setActiveId(null), 200);
  };
  const toggle = (id: string) => {
    window.clearTimeout(closeTimer.current);
    if (pinned && activeId === id) close();
    else {
      setActiveId(id);
      setPinned(true);
    }
  };
  /** Focus moving between a marker and its popover keeps the popover open. */
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && frame.current?.contains(next) && (next as HTMLElement).closest('[data-map-popover], [data-map-marker]')) return;
    scheduleClose();
  };

  useEscapeKey(dismiss, activeId !== null);
  useClickOutside(frame, close, pinned);

  const active = layout?.markers.find((marker) => marker.id === activeId) ?? null;
  // A trip that left the road while its popover was open takes the popover with it.
  useEffect(() => {
    if (activeId !== null && layout && !layout.markers.some((marker) => marker.id === activeId)) {
      setActiveId(null);
      setPinned(false);
    }
  }, [activeId, layout]);

  // The popover opens under its marker; only when it does not fit there, and does fit above, it opens above.
  useLayoutEffect(() => {
    if (activeId !== null && popover.current) setPopoverHeight(popover.current.offsetHeight);
  }, [activeId, width, dir]);
  const popoverWidth = Math.min(POPOVER_WIDTH, Math.max(0, width - 16));
  const roomBelow = active ? height - active.y - MARKER_RADIUS - 6 : 0;
  const roomAbove = active ? active.y - MARKER_RADIUS - 6 : 0;
  const popoverStyle = active
    ? {
        width: popoverWidth,
        left: Math.round(Math.min(Math.max(8, active.x - popoverWidth / 2), Math.max(8, width - popoverWidth - 8))),
        ...(roomBelow < popoverHeight && roomAbove >= popoverHeight
          ? { bottom: Math.round(height - active.y + MARKER_RADIUS + 6) }
          : { top: Math.round(active.y + MARKER_RADIUS + 6) }),
      }
    : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div ref={frame} dir="ltr" className="relative w-full select-none" style={{ height: height || undefined }} data-testid="corridor-map">
        {layout ? (
          <>
            <svg
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={tr(m.mapAria, { n: layout.markers.length })}
              className="block"
              onClick={pinned ? close : undefined}
            >
              <path d={layout.outline} className="fill-sunken stroke-line-strong" strokeWidth={1} />
              <path d={layout.musandam} className="fill-sunken stroke-line-strong" strokeWidth={1} />
              {layout.seas.map((sea) => (
                <text key={sea.key} x={sea.p.x} y={sea.p.y} textAnchor="middle" className="fill-ink-3 text-[11px] italic" aria-hidden="true">
                  {sea.text}
                </text>
              ))}
              {layout.legs.map(([a, b], index) => (
                <line key={index} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-line-strong" strokeWidth={1.5} strokeLinecap="round" />
              ))}
              {/* The routes in use today, then the selected trip's route: travelled part solid, the rest dashed. */}
              {layout.markers.map((marker) =>
                marker.path.length > 1 && marker.id !== activeId ? (
                  <polyline
                    key={marker.id}
                    points={toPoints(marker.path)}
                    fill="none"
                    className="stroke-accent"
                    strokeOpacity={activeId === null ? 0.4 : 0.18}
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null,
              )}
              {active && active.path.length > 1 ? (
                <>
                  <polyline
                    points={toPoints([...active.path.slice(0, active.leg + 1), active.at])}
                    fill="none"
                    className="stroke-accent"
                    strokeWidth={4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={toPoints([active.at, ...active.path.slice(active.leg + 1)])}
                    fill="none"
                    className="stroke-accent"
                    strokeWidth={3}
                    strokeDasharray="2 7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : null}
              {/* A hairline ties each waybill number to its truck, so the pair still reads where trucks are close together. */}
              {layout.markers.map((marker) => {
                const label = layout.tripLabels.get(marker.id);
                if (!label) return null;
                return (
                  <line
                    key={marker.id}
                    x1={marker.x}
                    y1={marker.y}
                    x2={Math.min(Math.max(marker.x, label.x), label.x + label.w)}
                    y2={Math.min(Math.max(marker.y, label.y), label.y + label.h)}
                    className={marker.row.delayed ? 'stroke-bad' : 'stroke-ink-3'}
                    strokeWidth={1}
                  />
                );
              })}
              {layout.nodes.map((node) => (
                <g key={node.id} transform={`translate(${node.p.x} ${node.p.y})`}>
                  <title>{`${node.fullName} (${tr(locationKind[node.kind])})`}</title>
                  <NodeShape kind={node.kind} />
                </g>
              ))}
            </svg>

            {layout.nodeLabels.map((label) => {
              const node = layout.nodes.find((item) => item.id === label.id);
              return (
                <span
                  key={label.id}
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute flex items-center justify-center rounded-sm bg-surface/75 leading-none font-medium whitespace-nowrap text-ink-2',
                    narrow ? 'text-[10.5px]' : 'text-[11.5px]',
                  )}
                  style={{ left: label.x, top: label.y, width: label.w, height: label.h }}
                >
                  {node?.name}
                </span>
              );
            })}

            {/* A full-size layer over the drawing; only the markers, their labels and the popover take the pointer. */}
            <ul aria-label={tr(m.mapTripsLabel)} className="pointer-events-none absolute inset-0 m-0 list-none p-0">
              {layout.markers.map((marker) => {
                const { trip, delayed, delayMinutes, origin, destination } = marker.row;
                const Icon = TRIP_STATUS_ICON[trip.status];
                const label = layout.tripLabels.get(marker.id);
                const open = marker.id === activeId;
                const name = tr(m.mapMarkerAria, {
                  waybill: trip.waybillNo,
                  status: tr(tripStatus[trip.status]),
                  origin: L(origin),
                  destination: L(destination),
                });
                return (
                  <li key={marker.id}>
                    <button
                      type="button"
                      ref={(element) => {
                        if (element) buttons.current.set(marker.id, element);
                        else buttons.current.delete(marker.id);
                      }}
                      data-map-marker=""
                      data-testid={`map-marker-${trip.waybillNo}`}
                      aria-label={delayed ? tr(m.mapMarkerDelayed, { label: name, delay: duration(delayMinutes) }) : name}
                      aria-expanded={open}
                      onClick={() => toggle(marker.id)}
                      onMouseEnter={() => show(marker.id)}
                      onMouseLeave={scheduleClose}
                      onFocus={() => {
                        if (!returningFocus.current) show(marker.id);
                      }}
                      onBlur={onBlur}
                      className={cn(
                        'pointer-events-auto absolute grid place-items-center rounded-full border-2 border-surface outline-offset-2',
                        MARKER_TONE[trip.status] ?? 'bg-ink-2 text-surface',
                        delayed && 'ring-2 ring-bad',
                        open ? 'z-[12]' : 'z-10',
                      )}
                      style={{ left: marker.x - MARKER_RADIUS, top: marker.y - MARKER_RADIUS, width: MARKER_RADIUS * 2, height: MARKER_RADIUS * 2 }}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                    </button>
                    {label ? (
                      <span
                        aria-hidden="true"
                        onClick={() => toggle(marker.id)}
                        onMouseEnter={() => show(marker.id)}
                        onMouseLeave={scheduleClose}
                        className={cn(
                          'num pointer-events-auto absolute flex cursor-pointer items-center justify-center gap-1 rounded-md border bg-surface text-[11px] leading-none font-semibold',
                          delayed ? 'border-bad text-bad' : open ? 'border-accent text-accent-ink' : 'border-line-strong text-ink',
                          open ? 'z-[11]' : 'z-[9]',
                        )}
                        style={{ left: label.x, top: label.y, width: label.w, height: label.h }}
                      >
                        {delayed ? <Clock className="size-3 shrink-0" aria-hidden="true" /> : null}
                        {narrow || label.compact ? shortWaybill(trip.waybillNo) : trip.waybillNo}
                      </span>
                    ) : null}
                    {open && popoverStyle ? (
                      <div
                        ref={popover}
                        data-map-popover=""
                        data-testid="map-popover"
                        role="group"
                        aria-label={trip.waybillNo}
                        dir={dir}
                        onMouseEnter={() => window.clearTimeout(closeTimer.current)}
                        onMouseLeave={scheduleClose}
                        onBlur={onBlur}
                        className="pointer-events-auto absolute z-20 rounded-xl border border-line bg-raised p-3 text-start text-sm text-ink shadow-overlay select-text"
                        style={popoverStyle}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="num text-[15px] font-semibold">{trip.waybillNo}</p>
                            <p className="mt-0.5 truncate text-[13px] text-ink-2">{L(marker.row.client) || '—'}</p>
                          </div>
                          <IconButton icon={X} label={tr(m.mapClosePopover)} size="sm" onClick={dismiss} className="-me-1 -mt-1 shrink-0" />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <TripStatusBadge status={trip.status} size="sm" />
                          {delayed ? <DelayedBadge minutes={delayMinutes} size="sm" /> : null}
                        </div>
                        <RouteLabel originId={trip.originId} destinationId={trip.destinationId} wrap className="mt-2 block font-medium" />
                        <dl className="mt-2 divide-y divide-line border-y border-line text-[13px]">
                          <div className="flex items-baseline justify-between gap-3 py-1.5">
                            <dt className="shrink-0 text-ink-2">{tr(terms.truck)}</dt>
                            <dd className="min-w-0 text-end text-ink">
                              {marker.row.truck ? (
                                <span className="inline-flex flex-wrap items-center justify-end gap-x-1.5">
                                  <Plate vehicle={marker.row.truck} />
                                  {marker.row.trailer ? (
                                    <>
                                      <span aria-hidden="true" className="text-ink-2">
                                        +
                                      </span>
                                      <span className="num text-ink-2">{marker.row.trailer.code}</span>
                                    </>
                                  ) : null}
                                </span>
                              ) : (
                                tr(m.noTruck)
                              )}
                            </dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3 py-1.5">
                            <dt className="shrink-0 text-ink-2">{tr(terms.driver)}</dt>
                            <dd className="min-w-0 text-end text-ink">{L(marker.row.driver) || tr(m.noDriver)}</dd>
                          </div>
                          {/* The estimate comes from the route and the progress so far; the promise is what the client was told. */}
                          {marker.row.eta ? (
                            <div className="flex items-baseline justify-between gap-3 py-1.5" data-testid="map-popover-eta">
                              <dt className="min-w-0 text-ink-2">{tr(terms.eta)}</dt>
                              <dd className="shrink-0 text-end whitespace-nowrap text-ink">{dateTime(marker.row.eta)}</dd>
                            </div>
                          ) : null}
                          <div className="flex items-baseline justify-between gap-3 py-1.5" data-testid="map-popover-promised">
                            <dt className="min-w-0 text-ink-2">{tr(terms.promisedDelivery)}</dt>
                            <dd className={cn('shrink-0 text-end whitespace-nowrap', delayed ? 'font-medium text-bad' : 'text-ink')}>{dateTime(trip.promisedDeliveryAt)}</dd>
                          </div>
                        </dl>
                        <div className="mt-2 text-[13px] text-ink-2">
                          <p>{tr(m.mapProgress, { pct: ltr(pct(marker.row.progressPct, 0)) })}</p>
                          {marker.row.lastPlace ? <p>{tr(m.mapLastSeen, { place: L(marker.row.lastPlace) })}</p> : null}
                        </div>
                        <Link to={path(`trips/${trip.id}`)} className={cn(buttonClasses({ variant: 'primary', size: 'sm', block: true }), 'mt-3')}>
                          {tr(m.mapOpenTrip)}
                        </Link>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </div>

      <ul aria-label={tr(m.mapLegend)} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-2">
        {KINDS.map((kind) => (
          <li key={kind} className="inline-flex items-center gap-1.5">
            <svg width={14} height={14} viewBox="-7 -7 14 14" aria-hidden="true" className="shrink-0">
              <NodeShape kind={kind} />
            </svg>
            {tr(locationKind[kind])}
          </li>
        ))}
        {MARKER_STATUSES.map((status) => {
          const Icon = TRIP_STATUS_ICON[status];
          return (
            <li key={status} className="inline-flex items-center gap-1.5">
              <span className={cn('grid size-4 shrink-0 place-items-center rounded-full', MARKER_TONE[status])}>
                <Icon className="size-2.5" aria-hidden="true" />
              </span>
              {tr(tripStatus[status])}
            </li>
          );
        })}
        <li className="inline-flex items-center gap-1.5">
          <span className="grid size-4 shrink-0 place-items-center rounded-full ring-2 ring-bad ring-inset">
            <Clock className="size-2.5 text-bad" aria-hidden="true" />
          </span>
          {tr(terms.delayed)}
        </li>
      </ul>
    </div>
  );
}
