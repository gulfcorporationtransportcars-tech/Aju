/**
 * Floor-plan editor of the branch this device works in: the tables drawn on the same 0–100 grid the point of
 * sale uses, dragged into place with the pointer (snapping to the grid) or nudged with the arrow keys, and edited
 * one at a time in the inspector beside the plan (label, seats, zone, shape, size, exact position). Changes are a
 * working copy until "Save floor plan" writes them in one go; the point of sale then shows the new layout.
 *
 * Like the point of sale, the plan is physical space and is laid out left to right in both languages.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Maximize2, Plus, ReceiptText, Save, Trash2, Undo2, UsersRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Alert, Badge, Button, DataTable, DropdownMenu, EmptyState, Field, Input, NumberInput, Panel, SegmentedControl, Select, cn, useToast, type Column } from '@/core/ui';
import {
  TABLE_ZONES,
  TABLE_ZONE_LABELS,
  errorMessage,
  updateBranch,
  type BranchConfig,
  type BranchError,
  type DiningTable,
  type TableShape,
  type TableZone,
} from '@/sectors/restaurant/data';
import {
  GRID,
  MAX_TABLE_SIDE,
  MIN_TABLE_SIDE,
  NUDGE,
  NUDGE_FAR,
  defaultTableSize,
  dropTable,
  freeSpot,
  newTableId,
  nextTableLabel,
  nudgeTable,
  overlappingTableIds,
  placeTable,
  sameFloorPlan,
  tableProblems,
  zoneFrames,
  type TableDraft,
} from '../lib';
import { COUNTS, br, m } from '../messages';
import { countText } from './shared';

/** The plan keeps the shape the point of sale draws at most (its height is at most 0.8 of its width). */
const PLANE_RATIO = '5 / 4';
const PLANE_MIN_WIDTH = 520;
/** A pointer must travel this far (px) before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

export interface FloorPlanEditorProps {
  branch: BranchConfig;
  /** Table ids used by every branch (a new table needs an id of its own). */
  takenIds: ReadonlySet<string>;
  /** Tables of this branch with open orders, and how many. */
  occupied: ReadonlyMap<string, number>;
}

interface DragState {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  origin: DiningTable;
  moved: boolean;
}

const zoneOrder = (zone: TableZone) => TABLE_ZONES.indexOf(zone);

/**
 * Unsaved floor plans of this window, by branch. Leaving the screen keeps them (the router cannot hold a link
 * back), so coming back finds the edits where they were, until they are saved or discarded; they are dropped
 * when the saved plan changed in the meantime. Reloading or closing the window with unsaved edits asks first.
 */
const unsavedPlans = new Map<string, { base: DiningTable[]; draft: DiningTable[] }>();

function keptDraft(branch: BranchConfig): DiningTable[] | null {
  const kept = unsavedPlans.get(branch.id);
  if (!kept) return null;
  if (sameFloorPlan(kept.base, branch.tables) && !sameFloorPlan(kept.draft, branch.tables)) return kept.draft;
  unsavedPlans.delete(branch.id);
  return null;
}
const naturalLabel = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export function FloorPlanEditor({ branch, takenIds, occupied }: FloorPlanEditorProps) {
  const { tr, L, lang, dir } = useI18n();
  const toast = useToast();
  const [restored] = useState(() => keptDraft(branch));
  const [draft, setDraft] = useState<DiningTable[]>(() => restored ?? branch.tables);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorValid, setInspectorValid] = useState(true);
  const [refusal, setRefusal] = useState<BranchError | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  // The plan saved in the store changed (this screen saved it, or another window did): follow it unless there
  // are edits here that have not been saved.
  const saved = useRef(branch.tables);
  useEffect(() => {
    if (branch.tables === saved.current) return;
    const previous = saved.current;
    saved.current = branch.tables;
    setDraft((current) => (sameFloorPlan(current, previous) ? branch.tables : current));
  }, [branch.tables]);

  useEffect(() => {
    if (!focusId) return;
    buttons.current.get(focusId)?.focus();
    setFocusId(null);
  }, [focusId]);

  const dirty = !sameFloorPlan(draft, branch.tables);

  useEffect(() => {
    if (dirty) unsavedPlans.set(branch.id, { base: branch.tables, draft });
    else unsavedPlans.delete(branch.id);
  }, [dirty, draft, branch.id, branch.tables]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the prompt only when a value is set.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const overlaps = useMemo(() => overlappingTableIds(draft), [draft]);
  const frames = useMemo(() => zoneFrames(draft), [draft]);
  const selected = draft.find((table) => table.id === selectedId) ?? null;
  const savedById = useMemo(() => new Map(branch.tables.map((table) => [table.id, table])), [branch.tables]);
  const seats = draft.reduce((sum, table) => sum + table.seats, 0);
  const canSave = dirty && overlaps.size === 0 && inspectorValid;

  const sentence = (table: DiningTable) =>
    tr(br.tableAria, { label: table.label, seats: countText(table.seats, COUNTS.seats, lang), zone: tr(TABLE_ZONE_LABELS[table.zone]) });
  const announceMove = (table: DiningTable) => setAnnouncement(tr(br.tableMoved, { label: table.label, x: Math.round(table.x), y: Math.round(table.y) }));

  const updateTable = (id: string, change: (table: DiningTable) => DiningTable) => {
    setDraft((current) => current.map((table) => (table.id === id ? change(table) : table)));
    setRefusal(null);
  };

  const select = (id: string | null) => {
    setSelectedId(id);
    setInspectorValid(true);
  };

  /* ------------------------------ pointer drag ------------------------------ */

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, table: DiningTable) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: table.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: table, moved: false };
    if (table.id !== selectedId) select(table.id);
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    const plane = planeRef.current?.getBoundingClientRect();
    if (!state || state.pointerId !== event.pointerId || !plane || plane.width === 0) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    state.moved = true;
    const next = dropTable(state.origin, state.origin.x + (dx / plane.width) * GRID, state.origin.y + (dy / plane.height) * GRID);
    updateTable(state.id, (table) => ({ ...table, x: next.x, y: next.y }));
  };

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (state.moved) {
      const table = draft.find((candidate) => candidate.id === state.id);
      if (table) announceMove(table);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, table: DiningTable) => {
    const step = event.shiftKey ? NUDGE_FAR : NUDGE;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    if (table.id !== selectedId) select(table.id);
    const next = nudgeTable(table, move[0], move[1]);
    updateTable(table.id, () => next);
    announceMove(next);
  };

  /* --------------------------------- actions -------------------------------- */

  const addTable = (zone: TableZone) => {
    const label = nextTableLabel(draft, zone);
    const size = defaultTableSize(4, 'rect');
    const spot = freeSpot(draft, size.w, size.h);
    const ids = new Set([...takenIds, ...draft.map((table) => table.id)]);
    const table: DiningTable = { id: newTableId(branch.id, label, ids), label, seats: 4, zone, shape: 'rect', ...size, ...spot };
    setDraft((current) => [...current, table]);
    setRefusal(null);
    select(table.id);
    setFocusId(table.id);
  };

  const removeTable = (table: DiningTable) => {
    setDraft((current) => current.filter((candidate) => candidate.id !== table.id));
    select(null);
    setRefusal(null);
    toast.info(tr(br.removed, { label: table.label }));
  };

  const discard = () => {
    setDraft(branch.tables);
    select(null);
    setRefusal(null);
  };

  const save = () => {
    if (!canSave) return;
    const result = updateBranch(branch.id, { tables: draft });
    if (!result.ok) return setRefusal(result.error);
    saved.current = result.value.tables;
    setDraft(result.value.tables);
    toast.success(tr(br.floorSaved), { description: tr(br.floorSavedBody) });
  };

  /* ---------------------------------- list ---------------------------------- */

  const rows = useMemo(() => [...draft].sort((a, b) => zoneOrder(a.zone) - zoneOrder(b.zone) || naturalLabel(a.label, b.label)), [draft]);
  const columns: Column<DiningTable>[] = [
    {
      key: 'label',
      header: tr(br.colTable),
      cell: (table) => {
        const before = savedById.get(table.id);
        const changed = before && !sameFloorPlan([before], [table]);
        return (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="num font-semibold">{table.label}</span>
            {!before ? <Badge size="sm" tone="info" icon={Plus}>{tr(br.newTable)}</Badge> : changed ? <Badge size="sm" tone="info">{tr(br.edited)}</Badge> : null}
            {occupied.has(table.id) ? (
              <Badge size="sm" tone="warn" icon={ReceiptText}>
                {tr(br.openOrderMark)}
              </Badge>
            ) : null}
          </span>
        );
      },
      sortValue: (table) => table.label,
    },
    { key: 'zone', header: tr(br.colZone), cell: (table) => tr(TABLE_ZONE_LABELS[table.zone]), sortValue: (table) => zoneOrder(table.zone) },
    { key: 'seats', header: tr(br.colSeats), align: 'end', cell: (table) => <span className="num">{table.seats}</span>, sortValue: (table) => table.seats },
    { key: 'shape', header: tr(br.colShape), cell: (table) => tr(table.shape === 'round' ? br.shapeRound : br.shapeRect), sortValue: (table) => table.shape, hideBelowWidth: 640 },
  ];

  return (
    <Panel
      id="floor-plan"
      title={tr(br.floorTitle, { name: L(branch) })}
      subtitle={tr(br.floorSubtitle)}
      className="min-w-0"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2" data-testid="floor-summary">
            <span>{tr(br.floorSummary, { tables: countText(draft.length, COUNTS.tables, lang), seats: countText(seats, COUNTS.seats, lang) })}</span>
            {dirty ? <Badge tone="warn">{tr(m.unsaved)}</Badge> : null}
            {dirty && restored ? <span data-testid="floor-kept">{tr(br.keptDraft)}</span> : null}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu
              label={tr(br.addTable)}
              trigger={
                <Button icon={Plus} data-testid="floor-add-table">
                  {tr(br.addTable)}
                </Button>
              }
              items={TABLE_ZONES.map((zone) => ({ id: zone, label: tr(TABLE_ZONE_LABELS[zone]), onSelect: () => addTable(zone), testId: `floor-add-${zone}` }))}
            />
            <Button icon={Undo2} onClick={discard} disabled={!dirty} data-testid="floor-discard">
              {tr(br.discard)}
            </Button>
            <Button variant="primary" icon={Save} onClick={save} disabled={!canSave} data-testid="floor-save">
              {tr(br.saveFloor)}
            </Button>
          </div>
        </div>

        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        {overlaps.size > 0 ? (
          <div data-testid="floor-overlap">
            <Alert tone="warn">
              {tr(br.overlap, {
                labels: draft
                  .filter((table) => overlaps.has(table.id))
                  .map((table) => table.label)
                  .sort(naturalLabel)
                  .join(lang === 'ar' ? '، ' : ', '),
              })}
            </Alert>
          </div>
        ) : null}
        {!inspectorValid ? <Alert tone="warn">{tr(br.fixTables)}</Alert> : null}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
          {/* Left to right like the plan inside it, so a narrow screen opens the plan at its left wall in both languages. */}
          <div dir="ltr" className="scrollbar-thin min-w-0 overflow-x-auto rounded-lg border border-line bg-sunken/60 p-4">
            <div
              ref={planeRef}
              dir="ltr"
              role="group"
              aria-label={tr(br.floorCanvas)}
              data-testid="floor-plane"
              className="relative w-full select-none"
              style={{
                aspectRatio: PLANE_RATIO,
                minWidth: PLANE_MIN_WIDTH,
                backgroundImage: 'linear-gradient(to right, var(--color-line) 1px, transparent 1px), linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)',
                backgroundSize: '10% 10%',
              }}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) select(null);
              }}
            >
              <div className="pointer-events-none absolute inset-0 rounded-sm border border-line-strong" aria-hidden="true" />
              {frames.map((frame) => (
                <div
                  key={frame.zone}
                  aria-hidden="true"
                  className="pointer-events-none absolute rounded-xl border border-dashed border-line-strong bg-surface/50"
                  style={{ left: `calc(${frame.x}% - 8px)`, top: `calc(${frame.y}% - 24px)`, width: `calc(${frame.w}% + 16px)`, height: `calc(${frame.h}% + 32px)` }}
                >
                  <span dir={dir} className="absolute start-2 top-0.5 max-w-[calc(100%-1rem)] truncate text-xs font-medium text-ink-2">
                    {tr(TABLE_ZONE_LABELS[frame.zone])}
                  </span>
                </div>
              ))}
              {draft.length === 0 ? (
                <div className="absolute inset-0 grid place-items-center">
                  <EmptyState icon={Plus} title={tr(br.noTables)} description={tr(br.noTablesBody)} />
                </div>
              ) : null}
              {draft.map((table) => {
                const isSelected = table.id === selectedId;
                const overlapping = overlaps.has(table.id);
                const busy = occupied.has(table.id);
                return (
                  <button
                    key={table.id}
                    ref={(element) => {
                      if (element) buttons.current.set(table.id, element);
                      else buttons.current.delete(table.id);
                    }}
                    type="button"
                    aria-label={busy ? `${sentence(table)}${lang === 'ar' ? '، ' : ', '}${tr(br.openOrderMark)}` : sentence(table)}
                    aria-pressed={isSelected}
                    data-testid={`floor-table-${table.label}`}
                    onPointerDown={(event) => onPointerDown(event, table)}
                    onPointerMove={onPointerMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onClick={() => select(table.id)}
                    onKeyDown={(event) => onKeyDown(event, table)}
                    className={cn(
                      'absolute flex touch-none cursor-grab flex-col items-center justify-center overflow-hidden border-2 leading-tight outline-none active:cursor-grabbing',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                      table.shape === 'round' ? 'rounded-[50%]' : 'rounded-lg',
                      overlapping
                        ? 'border-warn bg-warn-soft text-ink'
                        : isSelected
                          ? 'z-10 border-accent bg-accent-soft text-accent-ink'
                          : 'border-line-strong bg-surface text-ink hover:border-accent',
                    )}
                    style={{ left: `${table.x}%`, top: `${table.y}%`, width: `${table.w}%`, height: `${table.h}%` }}
                  >
                    <span className="num text-sm font-semibold">{table.label}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-ink-2">
                      <span className="inline-flex items-center gap-0.5">
                        <UsersRound className="size-3" aria-hidden="true" />
                        <span className="num">{table.seats}</span>
                      </span>
                      {busy ? <ReceiptText className="size-3 text-warn" aria-hidden="true" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
            <p aria-live="polite" dir={dir} className="sr-only">
              {announcement}
            </p>
          </div>

          <div className="min-w-0 rounded-lg border border-line p-4" data-testid="floor-inspector">
            {selected ? (
              <TableInspector
                key={selected.id}
                table={selected}
                otherLabels={draft.filter((table) => table.id !== selected.id).map((table) => table.label)}
                occupied={occupied.has(selected.id)}
                isNew={!savedById.has(selected.id)}
                onChange={(next) => updateTable(selected.id, () => next)}
                onRemove={() => removeTable(selected)}
                onValidity={setInspectorValid}
              />
            ) : (
              <p className="text-sm text-ink-2">{tr(br.selectHint)}</p>
            )}
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-ink">{tr(br.tablesList)}</h3>
          <div className="rounded-lg border border-line">
            <DataTable
              bare
              dense
              caption={tr(br.tablesList)}
              columns={columns}
              rows={rows}
              rowKey={(table) => table.id}
              onRowClick={(table) => {
                select(table.id);
                setFocusId(table.id);
              }}
              rowClassName={(table) => (table.id === selectedId ? 'bg-accent-soft/40' : undefined)}
              pageSize={0}
              empty={<EmptyState title={tr(br.noTables)} description={tr(br.noTablesBody)} />}
            />
          </div>
        </div>
      </div>
    </Panel>
  );
}

/* -------------------------------- inspector -------------------------------- */

interface TableInspectorProps {
  table: DiningTable;
  otherLabels: readonly string[];
  occupied: boolean;
  isNew: boolean;
  onChange: (table: DiningTable) => void;
  onRemove: () => void;
  onValidity: (valid: boolean) => void;
}

/** Edit one table. Label, seats and size may be mid-typing (empty, out of range): the plan keeps their last good value. */
function TableInspector({ table, otherLabels, occupied, isNew, onChange, onRemove, onValidity }: TableInspectorProps) {
  const { tr } = useI18n();
  const [form, setForm] = useState<TableDraft>({ label: table.label, seats: table.seats, zone: table.zone, shape: table.shape, w: table.w, h: table.h });
  const problems = tableProblems({ ...form, zone: table.zone, shape: table.shape }, otherLabels);
  const valid = Object.keys(problems).length === 0;
  useEffect(() => onValidity(valid), [valid, onValidity]);

  const sideOk = (value: number | null): value is number => value !== null && value >= MIN_TABLE_SIDE && value <= MAX_TABLE_SIDE;

  const setLabel = (label: string) => {
    setForm((current) => ({ ...current, label }));
    const trimmed = label.trim();
    if (trimmed && !otherLabels.some((other) => other.trim().toLowerCase() === trimmed.toLowerCase())) onChange({ ...table, label: trimmed });
  };
  const setSeats = (seats: number | null) => {
    setForm((current) => ({ ...current, seats }));
    if (seats !== null && Number.isInteger(seats) && seats >= 1 && seats <= 40) onChange({ ...table, seats });
  };
  const setSize = (w: number | null, h: number | null) => {
    setForm((current) => ({ ...current, w, h }));
    if (sideOk(w) && sideOk(h)) onChange(placeTable({ ...table, w, h }, table.x, table.y));
  };
  const fit = () => {
    const size = defaultTableSize(form.seats ?? table.seats, table.shape);
    setSize(size.w, size.h);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[15px] font-semibold text-ink">{tr(br.tableTitle, { label: table.label })}</h3>
        {isNew ? (
          <Badge size="sm" tone="info" icon={Plus}>
            {tr(br.newTable)}
          </Badge>
        ) : null}
        {occupied ? (
          <Badge size="sm" tone="warn" icon={ReceiptText}>
            {tr(br.openOrderMark)}
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label={tr(br.label)} required error={problems.label ? tr(problems.label === 'label_taken' ? br.labelTaken : br.labelRequired) : undefined}>
          <Input ltr name="tableLabel" value={form.label} maxLength={8} onChange={(event) => setLabel(event.target.value)} data-testid="table-label" />
        </Field>
        <Field label={tr(br.seats)} required error={problems.seats ? tr(br.seatsRange) : undefined}>
          <NumberInput name="tableSeats" value={form.seats} onChange={setSeats} min={1} max={40} />
        </Field>
      </div>

      <Field label={tr(br.zone)}>
        <Select
          name="tableZone"
          value={table.zone}
          onChange={(zone) => onChange({ ...table, zone: zone as TableZone })}
          options={TABLE_ZONES.map((zone) => ({ value: zone, label: tr(TABLE_ZONE_LABELS[zone]) }))}
        />
      </Field>

      <Field label={tr(br.shape)}>
        <SegmentedControl<TableShape>
          label={tr(br.shape)}
          size="sm"
          value={table.shape}
          onChange={(shape) => onChange({ ...table, shape })}
          options={[
            { value: 'rect', label: tr(br.shapeRect), testId: 'table-shape-rect' },
            { value: 'round', label: tr(br.shapeRound), testId: 'table-shape-round' },
          ]}
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] font-medium text-ink">{tr(br.size)}</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr(br.width)}>
            <NumberInput name="tableWidth" value={form.w} onChange={(w) => setSize(w, form.h)} min={MIN_TABLE_SIDE} max={MAX_TABLE_SIDE} invalid={!!problems.size} />
          </Field>
          <Field label={tr(br.depth)}>
            <NumberInput name="tableDepth" value={form.h} onChange={(h) => setSize(form.w, h)} min={MIN_TABLE_SIDE} max={MAX_TABLE_SIDE} invalid={!!problems.size} />
          </Field>
        </div>
        {problems.size ? <p className="text-[13px] font-medium text-bad">{tr(br.sizeRange)}</p> : null}
        <div>
          <Button size="sm" variant="ghost" icon={Maximize2} onClick={fit}>
            {tr(br.fitSize)}
          </Button>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] font-medium text-ink">{tr(br.position)}</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr(br.across)}>
            <NumberInput value={Math.round(table.x)} onChange={(x) => x !== null && onChange(placeTable(table, x, table.y))} min={0} max={GRID - table.w} />
          </Field>
          <Field label={tr(br.down)}>
            <NumberInput value={Math.round(table.y)} onChange={(y) => y !== null && onChange(placeTable(table, table.x, y))} min={0} max={GRID - table.h} />
          </Field>
        </div>
        <p className="text-xs text-ink-2">{tr(br.percentHint)}</p>
      </fieldset>

      <div className="border-t border-line pt-3">
        <Button variant="danger" size="sm" icon={Trash2} onClick={onRemove} disabled={occupied} data-testid="table-remove">
          {tr(br.removeTable)}
        </Button>
        {occupied ? <p className="mt-2 text-[13px] text-ink-2">{tr(br.occupiedNoRemove)}</p> : null}
      </div>
    </div>
  );
}
