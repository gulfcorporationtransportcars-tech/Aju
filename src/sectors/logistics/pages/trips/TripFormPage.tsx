/**
 * New shipment — and, with `?edit=<tripId>`, the same form for a trip that is
 * not yet delivered. Sections rather than steps: client, shipper and
 * consignee, route, cargo, schedule, charges, an optional immediate
 * assignment, notes. Saving a new shipment issues the waybill number and
 * opens the trip. An unsaved new shipment is kept as a draft for the person
 * in this window, so a reload brings it back.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, FileClock, Route, X } from 'lucide-react';
import { useCurrentUser } from '@/core/auth';
import { todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { computeTotals } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa, ISODateTime } from '@/core/types';
import {
  Alert,
  Badge,
  BilingualInput,
  Button,
  Combobox,
  DateTimeInput,
  EmptyState,
  Field,
  IconButton,
  Input,
  LinkButton,
  Money,
  MoneyInput,
  NumberInput,
  PageHeader,
  Panel,
  Select,
  Switch,
  useToast,
  type BilingualValue,
} from '@/core/ui';
import {
  assignTrip,
  CARGO_TYPES,
  cargoType,
  createMarginContext,
  createTrip,
  defaultGateFees,
  documentType,
  errorMessage,
  estimateTripMargin,
  gatedStops,
  isContractActiveOn,
  LOCATIONS,
  locationKind,
  PACKAGE_UNITS,
  packageUnit,
  routeBetween,
  terms,
  updateTrip,
  updateTripCosts,
  useLogistics,
  type Cargo,
  type CargoType,
  type Client,
  type LogisticsErrorCode,
  type PackageUnit,
  type Party,
  type Trip,
  type TripCostsPatch,
} from '@/sectors/logistics/data';
import { AmountRows } from './components/AmountRows';
import { AssignmentFields, checkAssignment, EMPTY_ASSIGNMENT, type AssignmentValue } from './components/AssignmentFields';
import { RouteLabel } from './components/TripBits';
import { clearDraft, readDraft, tripDraftKey, writeDraft } from './draft';
import { useTripPermissions } from './hooks';
import { formatQuantity, placeName, roundUpMinutes, wholeCode } from './lib';
import { m } from './messages';

const FORM_ID = 'trip-form';
/** Loading and offloading time added to the driving time when a delivery time is suggested. */
const HANDLING_HOURS = 2;
const HOUR_MS = 3_600_000;

interface PartyState {
  name: BilingualValue;
  phone: string;
  address: BilingualValue;
}

interface FormState {
  clientId: string | null;
  /** `''` = a spot shipment billed by waybill. */
  contractId: string;
  shipper: PartyState;
  /** The shipper block still mirrors the client record (so choosing another client replaces it). */
  shipperFromClient: boolean;
  consignee: PartyState;
  originId: string | null;
  destinationId: string | null;
  distanceKm: number | null;
  distanceEdited: boolean;
  hours: number | null;
  hoursEdited: boolean;
  description: BilingualValue;
  cargoType: CargoType;
  weightTons: number | null;
  volumeCbm: number | null;
  packages: number | null;
  packageUnit: PackageUnit;
  /** Instants entered in Oman time; `''` while a part of the date and time is missing. */
  pickupAt: ISODateTime | '';
  promisedAt: ISODateTime | '';
  promisedEdited: boolean;
  freight: Baisa | null;
  gateFees: Baisa | null;
  gateFeesEdited: boolean;
  otherCosts: Baisa | null;
  assignNow: boolean;
  assignment: AssignmentValue;
  notes: BilingualValue;
}

type FieldKey = 'client' | 'shipperName' | 'consigneeName' | 'origin' | 'destination' | 'distance' | 'description' | 'weight' | 'pickup' | 'promised' | 'charges' | 'assignment';
/** The optional amounts of the charges panel, whose text may not read as an amount. */
type ChargeKey = 'freight' | 'gateFees' | 'otherCosts';

const EMPTY_PARTY: PartyState = { name: { ar: '', en: '' }, phone: '', address: { ar: '', en: '' } };
const partyState = (party: Party): PartyState => ({
  name: { ar: party.name_ar, en: party.name_en },
  phone: party.phone,
  address: { ar: party.address_ar, en: party.address_en },
});
const partyOfClient = (client: Client): PartyState => ({
  name: { ar: client.name_ar, en: client.name_en },
  phone: client.phone,
  address: { ar: client.address_ar, en: client.address_en },
});
const partyInput = (party: PartyState) => ({
  name_ar: party.name.ar,
  name_en: party.name.en,
  phone: party.phone,
  address_ar: party.address.ar,
  address_en: party.address.en,
});
const blank = (value: BilingualValue) => value.ar.trim() === '' && value.en.trim() === '';

/** Pickup time + driving time + handling, rounded up to a quarter of an hour. */
function suggestedDelivery(pickupAt: ISODateTime | '', hours: number | null): ISODateTime | null {
  if (!pickupAt || hours === null || !(hours > 0)) return null;
  return new Date(roundUpMinutes(Date.parse(pickupAt) + (hours + HANDLING_HOURS) * HOUR_MS, 15)).toISOString();
}

function newState(): FormState {
  return {
    clientId: null,
    contractId: '',
    shipper: EMPTY_PARTY,
    shipperFromClient: true,
    consignee: EMPTY_PARTY,
    originId: null,
    destinationId: null,
    distanceKm: null,
    distanceEdited: false,
    hours: null,
    hoursEdited: false,
    description: { ar: '', en: '' },
    cargoType: 'general',
    weightTons: null,
    volumeCbm: null,
    packages: null,
    packageUnit: 'pallets',
    pickupAt: new Date(roundUpMinutes(Date.now() + HOUR_MS, 60)).toISOString(),
    promisedAt: '',
    promisedEdited: false,
    freight: null,
    gateFees: null,
    gateFeesEdited: false,
    otherCosts: null,
    assignNow: false,
    assignment: EMPTY_ASSIGNMENT,
    notes: { ar: '', en: '' },
  };
}

/** A restored draft must have the form's shape (an older or damaged one is ignored). */
function isFormState(value: unknown): value is FormState {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Partial<Record<keyof FormState, unknown>>;
  const filled = newState();
  return (
    (Object.keys(filled) as (keyof FormState)[]).every((key) => key in draft && (draft[key] === null || typeof draft[key] === typeof filled[key] || filled[key] === null)) &&
    typeof draft.pickupAt === 'string' &&
    typeof draft.promisedAt === 'string'
  );
}

function stateOfTrip(trip: Trip): FormState {
  const route = routeBetween(trip.originId, trip.destinationId);
  return {
    clientId: trip.clientId,
    contractId: trip.contractId ?? '',
    shipper: partyState(trip.shipper),
    shipperFromClient: false,
    consignee: partyState(trip.consignee),
    originId: trip.originId,
    destinationId: trip.destinationId,
    distanceKm: trip.distanceKm,
    distanceEdited: trip.distanceKm !== route?.km,
    hours: route?.hours ?? null,
    hoursEdited: false,
    description: { ar: trip.cargo.description_ar, en: trip.cargo.description_en },
    cargoType: trip.cargo.type,
    weightTons: trip.cargo.weightTons,
    volumeCbm: trip.cargo.volumeCbm || null,
    packages: trip.cargo.packages || null,
    packageUnit: trip.cargo.packageUnit,
    pickupAt: trip.pickupAt,
    promisedAt: trip.promisedDeliveryAt,
    promisedEdited: true,
    freight: trip.freightCharge,
    gateFees: trip.costs.gateFees,
    gateFeesEdited: trip.costs.gateFees !== defaultGateFees(trip.originId, trip.destinationId),
    otherCosts: trip.costs.otherCosts || null,
    assignNow: false,
    assignment: EMPTY_ASSIGNMENT,
    notes: { ar: trip.notes_ar, en: trip.notes_en },
  };
}

export default function TripFormPage() {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const [params] = useSearchParams();
  const editId = params.get('edit');
  const trip = useLogistics((state) => (editId ? state.trips.find((candidate) => candidate.id === editId) : undefined));

  if (editId && !trip) {
    return (
      <>
        <PageHeader title={tr(m.tripNotFoundTitle)} back={{ to: path('trips'), label: tr(m.tripsTitle) }} />
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState icon={Route} title={tr(m.tripNotFoundTitle)} description={tr(m.tripNotFoundBody)} action={<LinkButton to={path('trips')}>{tr(m.backToTrips)}</LinkButton>} />
        </div>
      </>
    );
  }
  if (trip && (trip.status === 'delivered' || trip.status === 'cancelled')) {
    return (
      <>
        <PageHeader title={tr(m.editShipmentTitle, { waybill: trip.waybillNo })} back={{ to: path(`trips/${trip.id}`), label: trip.waybillNo }} />
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState
            icon={Route}
            title={tr(m.cannotEditTitle)}
            description={tr(errorMessage('trip_closed'))}
            action={<LinkButton to={path(`trips/${trip.id}`)}>{tr(m.openTrip)}</LinkButton>}
          />
        </div>
      </>
    );
  }
  return <TripForm key={trip?.id ?? 'new'} trip={trip} />;
}

function TripForm({ trip }: { trip: Trip | undefined }) {
  const { tr, L, lang, duration, dateTime, pct } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const vat = useVat();
  const { canSeeFinance } = useTripPermissions();
  const data = useLogistics();
  const user = useCurrentUser();
  /** Only a new shipment keeps a draft: an edit starts from the saved trip every time. */
  const draftKey = trip ? null : tripDraftKey(user?.id);
  const [restored] = useState(() => readDraft(draftKey, isFormState));
  const [draftNotice, setDraftNotice] = useState<ISODateTime | null>(() => restored?.savedAt ?? null);
  const [state, setState] = useState<FormState>(() => (trip ? stateOfTrip(trip) : (restored?.state ?? newState())));
  /** Something was typed or chosen since the form opened (or since the draft was discarded). */
  const changed = useRef(false);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [failure, setFailure] = useState<LogisticsErrorCode | null>(null);
  /** Set the moment a save starts, so a second click before the page has moved on books nothing twice. */
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  /** Charges whose text cannot be read as an amount: they would otherwise be saved as "no amount". */
  const [unreadable, setUnreadable] = useState<Partial<Record<ChargeKey, boolean>>>({});
  const flagUnreadable = (key: ChargeKey) => (bad: boolean) => setUnreadable((current) => ({ ...current, [key]: bad }));

  const editing = trip !== undefined;
  /** After dispatch the store freezes the client, the route, the weight and the pickup time. */
  const locked = editing && trip.status !== 'booked';
  const invoiced = editing && Boolean(trip.invoiceId);
  useDocumentTitle(editing ? tr(m.editShipmentTitle, { waybill: trip.waybillNo }) : tr(m.newShipment));

  const patch = (changes: Partial<FormState>) => {
    setFailure(null);
    changed.current = true;
    setState((current) => ({ ...current, ...changes }));
  };

  // Keep the unsaved shipment for this person in this window (nothing is written before the first change).
  useEffect(() => {
    if (draftKey && changed.current && !submitting.current) writeDraft(draftKey, state);
  }, [draftKey, state]);

  const discardDraft = () => {
    clearDraft(draftKey);
    changed.current = false;
    setDraftNotice(null);
    setTouched({});
    setFailure(null);
    setState(newState());
  };
  const touch = (key: FieldKey) => setTouched((current) => (current[key] ? current : { ...current, [key]: true }));

  /* ------------------------------- derived -------------------------------- */

  const client = state.clientId ? data.clients.find((candidate) => candidate.id === state.clientId) : undefined;
  const pickupAt = state.pickupAt || null;
  const promisedAt = state.promisedAt || null;
  const pickupDay = pickupAt ? toOmanDate(pickupAt) : '';
  const contracts = useMemo(
    () => (state.clientId ? data.contracts.filter((contract) => contract.clientId === state.clientId && isContractActiveOn(contract, pickupDay || todayISO())) : []),
    [data.contracts, state.clientId, pickupDay],
  );
  const underContract = state.contractId !== '';
  const sameEnds = state.originId !== null && state.originId === state.destinationId;
  const route = state.originId && state.destinationId && !sameEnds ? routeBetween(state.originId, state.destinationId) : null;
  const via = (route?.path ?? []).slice(1, -1);
  const stops = state.originId && state.destinationId ? gatedStops(state.originId, state.destinationId) : [];
  const suggestion = suggestedDelivery(state.pickupAt, state.hours);

  const cargo = useMemo<Cargo>(
    () => ({
      description_ar: state.description.ar.trim() || state.description.en.trim(),
      description_en: state.description.en.trim() || state.description.ar.trim(),
      type: state.cargoType,
      weightTons: state.weightTons ?? 0,
      volumeCbm: state.volumeCbm ?? 0,
      packages: state.packages ?? 0,
      packageUnit: state.packageUnit,
    }),
    [state.description, state.cargoType, state.weightTons, state.volumeCbm, state.packages, state.packageUnit],
  );
  const shipment = useMemo(
    () =>
      state.originId && state.destinationId && !sameEnds && state.distanceKm && cargo.weightTons > 0
        ? { originId: state.originId, destinationId: state.destinationId, distanceKm: state.distanceKm, cargo }
        : null,
    [state.originId, state.destinationId, sameEnds, state.distanceKm, cargo],
  );
  const assignmentCheck = useMemo(
    () => (shipment && state.assignNow ? checkAssignment(data, shipment, state.assignment) : null),
    [data, shipment, state.assignNow, state.assignment],
  );

  const freight = underContract ? 0 : (state.freight ?? 0);
  const totals = computeTotals([{ amount: freight }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct });
  const gateFees = state.gateFees ?? (state.originId && state.destinationId ? defaultGateFees(state.originId, state.destinationId) : 0);
  const marginContext = useMemo(() => createMarginContext(data), [data]);
  const estimate =
    state.originId && state.destinationId && !sameEnds
      ? estimateTripMargin(
          data,
          {
            originId: state.originId,
            destinationId: state.destinationId,
            distanceKm: state.distanceKm,
            truckId: state.assignNow ? state.assignment.truckId : (trip?.truckId ?? null),
            driverId: state.assignNow ? state.assignment.driverId : (trip?.driverId ?? null),
            freightCharge: freight,
            driverAllowance: state.assignNow ? state.assignment.allowance : (trip?.costs.driverAllowance ?? null),
            gateFees,
            otherCosts: state.otherCosts ?? 0,
          },
          marginContext,
        )
      : null;

  /* ------------------------------ validation ------------------------------ */

  const errors: Partial<Record<FieldKey, string>> = {};
  if (!client) errors.client = tr(m.chooseClientError);
  if (blank(state.shipper.name)) errors.shipperName = tr(errorMessage('shipper_required'));
  if (blank(state.consignee.name)) errors.consigneeName = tr(errorMessage('consignee_required'));
  if (!state.originId) errors.origin = tr(m.chooseOriginError);
  if (!state.destinationId) errors.destination = tr(m.chooseDestinationError);
  else if (sameEnds) errors.destination = tr(m.sameEndsError);
  if (state.distanceKm === null || !(state.distanceKm > 0)) errors.distance = tr(m.enterDistanceError);
  if (blank(state.description)) errors.description = tr(errorMessage('cargo_required'));
  if (state.weightTons === null || !(state.weightTons > 0)) errors.weight = tr(errorMessage('invalid_weight'));
  if (!pickupAt) errors.pickup = tr(m.enterPickupError);
  if (!promisedAt) errors.promised = tr(m.enterPromisedError);
  else if (pickupAt && Date.parse(promisedAt) < Date.parse(pickupAt)) errors.promised = tr(errorMessage('invalid_schedule'));
  if (unreadable.freight || unreadable.gateFees || unreadable.otherCosts) errors.charges = tr(common.invalidAmount);
  if (state.assignNow && (!assignmentCheck?.complete || (assignmentCheck.driver && state.assignment.allowance === null))) {
    errors.assignment = tr(m.completeAssignmentError);
  }
  const invalid = Object.keys(errors).length > 0;
  const shown = (key: FieldKey) => (touched[key] ? errors[key] : undefined);
  const MISSING_LABEL: Record<FieldKey, string> = {
    client: tr(terms.client),
    shipperName: tr(m.shipperName),
    consigneeName: tr(m.consigneeName),
    origin: tr(terms.origin),
    destination: tr(terms.destination),
    distance: tr(terms.distance),
    description: tr(m.cargoDescription),
    weight: tr(terms.weight),
    pickup: tr(terms.pickup),
    promised: tr(terms.promisedDelivery),
    charges: tr(m.chargesPanel),
    assignment: tr(m.assignmentPanel),
  };
  const missing = (Object.keys(errors) as FieldKey[]).map((key) => MISSING_LABEL[key]);

  /* ------------------------------- handlers ------------------------------- */

  const pickClient = (clientId: string | null) => {
    const picked = clientId ? data.clients.find((candidate) => candidate.id === clientId) : undefined;
    touch('client');
    patch({
      clientId,
      contractId: '',
      ...(picked && (state.shipperFromClient || blank(state.shipper.name)) ? { shipper: partyOfClient(picked), shipperFromClient: true } : {}),
    });
  };

  /** A new origin or destination refreshes whatever still follows the route table. */
  const setRoute = (originId: string | null, destinationId: string | null) => {
    const next = originId && destinationId && originId !== destinationId ? routeBetween(originId, destinationId) : null;
    const hours = state.hoursEdited ? state.hours : (next?.hours ?? null);
    const delivery = state.promisedEdited ? null : suggestedDelivery(state.pickupAt, hours);
    patch({
      originId,
      destinationId,
      distanceKm: state.distanceEdited ? state.distanceKm : (next?.km ?? null),
      hours,
      gateFees: state.gateFeesEdited ? state.gateFees : originId && destinationId ? defaultGateFees(originId, destinationId) : null,
      ...(delivery ? { promisedAt: delivery } : {}),
    });
  };

  const setPickup = (pickupAt: ISODateTime | '') => {
    const delivery = state.promisedEdited ? null : suggestedDelivery(pickupAt, state.hours);
    patch({ pickupAt, ...(delivery ? { promisedAt: delivery } : {}) });
  };

  const setHours = (hours: number | null) => {
    const delivery = state.promisedEdited ? null : suggestedDelivery(state.pickupAt, hours);
    patch({ hours, hoursEdited: true, ...(delivery ? { promisedAt: delivery } : {}) });
  };

  const fail = (code: LogisticsErrorCode) => {
    submitting.current = false;
    setSaving(false);
    setFailure(code);
    toast.error(tr(errorMessage(code)));
    document.getElementById('workspace-main')?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // A second click (or Enter) while the first save is under way: the waybill is being booked already.
    if (submitting.current) return;
    if (invalid || !state.clientId || !state.originId || !state.destinationId || !pickupAt || !promisedAt || state.distanceKm === null || state.weightTons === null) {
      setTouched({ client: true, shipperName: true, consigneeName: true, origin: true, destination: true, distance: true, description: true, weight: true, pickup: true, promised: true, charges: true, assignment: true });
      return;
    }
    submitting.current = true;
    setSaving(true);
    const cargoInput = {
      description_ar: state.description.ar,
      description_en: state.description.en,
      type: state.cargoType,
      weightTons: state.weightTons,
      volumeCbm: state.volumeCbm ?? 0,
      packages: state.packages ?? 0,
      packageUnit: state.packageUnit,
    };

    if (!editing) {
      const created = createTrip({
        clientId: state.clientId,
        contractId: state.contractId || null,
        shipper: partyInput(state.shipper),
        consignee: partyInput(state.consignee),
        originId: state.originId,
        destinationId: state.destinationId,
        distanceKm: state.distanceKm,
        cargo: cargoInput,
        pickupAt,
        promisedDeliveryAt: promisedAt,
        freightCharge: freight,
        ...(state.gateFees !== null ? { gateFees: state.gateFees } : {}),
        otherCosts: state.otherCosts ?? 0,
        notes: state.notes,
      });
      if (!created.ok) return fail(created.error);
      const booked = created.value;
      let assignmentFailed: LogisticsErrorCode | null = null;
      if (state.assignNow && assignmentCheck?.truck && assignmentCheck.driver) {
        const assigned = assignTrip(booked.id, {
          truckId: assignmentCheck.truck.id,
          trailerId: assignmentCheck.trailer?.id ?? null,
          driverId: assignmentCheck.driver.id,
          ...(state.assignment.allowance !== null ? { driverAllowance: state.assignment.allowance } : {}),
        });
        if (!assigned.ok) assignmentFailed = assigned.error;
      }
      clearDraft(draftKey);
      toast.success(tr(m.shipmentBooked, { waybill: wholeCode(booked.waybillNo) }));
      if (assignmentFailed) toast.warn(tr(m.bookedButNotAssigned), { description: tr(errorMessage(assignmentFailed)), durationMs: 9000 });
      navigate(path(`trips/${booked.id}`));
      return;
    }

    const updated = updateTrip(
      trip.id,
      locked
        ? {
            shipper: partyInput(state.shipper),
            consignee: partyInput(state.consignee),
            cargo: { description_ar: cargoInput.description_ar, description_en: cargoInput.description_en, type: cargoInput.type, volumeCbm: cargoInput.volumeCbm, packages: cargoInput.packages, packageUnit: cargoInput.packageUnit },
            promisedDeliveryAt: promisedAt,
            notes: state.notes,
          }
        : {
            clientId: state.clientId,
            contractId: state.contractId || null,
            shipper: partyInput(state.shipper),
            consignee: partyInput(state.consignee),
            originId: state.originId,
            destinationId: state.destinationId,
            distanceKm: state.distanceKm,
            cargo: cargoInput,
            pickupAt,
            promisedDeliveryAt: promisedAt,
            notes: state.notes,
          },
    );
    if (!updated.ok) return fail(updated.error);
    const saved = updated.value;
    const costs: TripCostsPatch = {
      ...(!saved.contractId && !saved.invoiceId && freight !== saved.freightCharge ? { freightCharge: freight } : {}),
      ...(state.gateFees !== null && state.gateFees !== saved.costs.gateFees ? { gateFees: state.gateFees } : {}),
      ...((state.otherCosts ?? 0) !== saved.costs.otherCosts ? { otherCosts: state.otherCosts ?? 0 } : {}),
    };
    if (Object.keys(costs).length > 0) {
      const priced = updateTripCosts(trip.id, costs);
      if (!priced.ok) return fail(priced.error);
    }
    toast.success(tr(m.shipmentUpdated, { waybill: wholeCode(trip.waybillNo) }));
    navigate(path(`trips/${trip.id}`));
  };

  /* -------------------------------- options ------------------------------- */

  const clientOptions = useMemo(
    () =>
      data.clients
        .filter((candidate) => candidate.active || candidate.id === state.clientId)
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((candidate) => ({ value: candidate.id, label: L(candidate), hint: candidate.code })),
    [data.clients, state.clientId, L],
  );
  const placeOptions = useMemo(
    () => LOCATIONS.map((location) => ({ value: location.id, label: L(location), hint: `${tr(locationKind[location.kind])}${lang === 'ar' ? '، ' : ', '}${L(location, 'region')}` })),
    [L, tr, lang],
  );

  const partyFields = (key: 'shipper' | 'consignee', heading: string, nameLabel: string, errorKey: 'shipperName' | 'consigneeName'): ReactNode => {
    const party = state[key];
    const setParty = (changes: Partial<PartyState>) => patch({ [key]: { ...party, ...changes }, ...(key === 'shipper' ? { shipperFromClient: false } : {}) });
    const headingId = `${FORM_ID}-${key}-heading`;
    return (
      <div role="group" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={headingId} className="text-sm font-semibold text-ink">
            {heading}
          </h3>
          <Button
            size="sm"
            variant="ghost"
            disabled={!client}
            onClick={() => {
              if (!client) return;
              touch(errorKey);
              patch({ [key]: partyOfClient(client), ...(key === 'shipper' ? { shipperFromClient: true } : {}) });
            }}
            data-testid={`${key}-use-client`}
          >
            {tr(m.useClientDetails)}
          </Button>
        </div>
        <div onBlur={() => touch(errorKey)}>
          <BilingualInput label={nameLabel} required="either" value={party.name} onChange={(name) => setParty({ name })} error={shown(errorKey)} />
        </div>
        <div className="grid gap-x-3 sm:grid-cols-2">
          <Field label={tr(common.phone)}>
            <Input value={party.phone} onChange={(event) => setParty({ phone: event.target.value })} ltr type="tel" inputMode="tel" maxLength={20} placeholder="+968" autoComplete="off" />
          </Field>
        </div>
        <BilingualInput label={tr(common.address)} value={party.address} onChange={(address) => setParty({ address })} />
      </div>
    );
  };

  const backTo = editing ? path(`trips/${trip.id}`) : path('trips');

  return (
    <>
      <PageHeader
        back={{ to: backTo, label: editing ? trip.waybillNo : tr(m.tripsTitle) }}
        title={editing ? tr(m.editShipmentTitle, { waybill: trip.waybillNo }) : tr(m.newShipment)}
        subtitle={editing ? (locked ? tr(errorMessage('trip_locked')) : tr(m.editShipmentSubtitle)) : tr(m.newShipmentSubtitle)}
      />

      <form id={FORM_ID} onSubmit={submit} noValidate className="grid items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          {failure ? (
            <Alert tone="bad" title={tr(m.couldNotSave)}>
              {tr(errorMessage(failure))}
            </Alert>
          ) : null}

          {draftNotice ? (
            <Alert
              tone="info"
              icon={FileClock}
              title={tr(m.draftRestoredTitle)}
              action={
                <>
                  <Button size="sm" onClick={discardDraft} data-testid="trip-draft-discard">
                    {tr(m.discardDraft)}
                  </Button>
                  <IconButton icon={X} size="sm" label={tr(common.close)} onClick={() => setDraftNotice(null)} />
                </>
              }
            >
              <span data-testid="trip-draft-restored">{tr(m.draftRestoredBody, { time: dateTime(draftNotice) })}</span>
            </Alert>
          ) : null}

          <Panel title={tr(terms.client)}>
            <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
              <Field label={tr(terms.client)} required error={shown('client')} hint={client ? tr(m.clientTermsHint, { days: client.paymentTermsDays }) : tr(m.clientHint)}>
                <Combobox options={clientOptions} value={state.clientId} onChange={pickClient} placeholder={tr(m.chooseClient)} disabled={locked} />
              </Field>
              {data.clients.length === 0 ? (
                // A new company file: the first shipment needs its client on record first.
                <Alert tone="info" className="sm:col-span-2" action={<LinkButton to={path('clients')} size="sm" variant="outline" data-testid="trip-add-first-client">{tr(m.addFirstClient)}</LinkButton>}>
                  {tr(m.noClientsYet)}
                </Alert>
              ) : null}
              {contracts.length > 0 || underContract ? (
                <Field label={tr(m.billing)} hint={underContract ? tr(errorMessage('trip_under_contract')) : tr(m.billingHint)}>
                  <Select
                    value={state.contractId}
                    onChange={(contractId) => patch({ contractId })}
                    disabled={locked || invoiced}
                    options={[
                      { value: '', label: tr(m.billByWaybill) },
                      ...contracts.map((contract) => ({ value: contract.id, label: `${contract.number}  ${L(contract, 'title')}` })),
                    ]}
                  />
                </Field>
              ) : null}
            </div>
          </Panel>

          <Panel title={tr(m.partiesPanel)}>
            <div className="flex flex-col gap-5">
              {partyFields('shipper', tr(terms.shipper), tr(m.shipperName), 'shipperName')}
              <hr className="border-line" />
              {partyFields('consignee', tr(terms.consignee), tr(m.consigneeName), 'consigneeName')}
            </div>
          </Panel>

          <Panel title={tr(m.routePanel)}>
            <div className="grid gap-x-3 gap-y-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <Field label={tr(terms.origin)} required error={shown('origin')}>
                <Combobox
                  options={placeOptions}
                  value={state.originId}
                  onChange={(originId) => {
                    touch('origin');
                    setRoute(originId, state.destinationId);
                  }}
                  placeholder={tr(m.choosePlace)}
                  disabled={locked}
                />
              </Field>
              <div className="flex items-end justify-center sm:pb-0.5">
                <IconButton
                  icon={ArrowLeftRight}
                  variant="secondary"
                  label={tr(m.swapRoute)}
                  disabled={locked || (!state.originId && !state.destinationId)}
                  onClick={() => setRoute(state.destinationId, state.originId)}
                />
              </div>
              <Field label={tr(terms.destination)} required error={shown('destination')}>
                <Combobox
                  options={placeOptions}
                  value={state.destinationId}
                  onChange={(destinationId) => {
                    touch('destination');
                    setRoute(state.originId, destinationId);
                  }}
                  placeholder={tr(m.choosePlace)}
                  disabled={locked}
                />
              </Field>
            </div>
            <div className="mt-4 grid gap-x-4 gap-y-4 sm:grid-cols-2">
              <Field
                label={tr(terms.distance)}
                required
                error={shown('distance')}
                hint={route ? tr(state.distanceEdited ? m.distanceTableDiffers : m.distanceFromTable, { km: formatQuantity(route.km, 1) }) : tr(m.distanceHint)}
              >
                <div onBlur={() => touch('distance')}>
                  <NumberInput
                    value={state.distanceKm}
                    onChange={(distanceKm) => patch({ distanceKm, distanceEdited: true })}
                    min={0}
                    max={5000}
                    step={5}
                    decimals={1}
                    suffix={tr(terms.km)}
                    disabled={locked}
                  />
                </div>
              </Field>
              <Field label={tr(m.drivingHours)} hint={tr(m.drivingHoursHint, { handling: duration(HANDLING_HOURS * 60) })}>
                <NumberInput value={state.hours} onChange={setHours} min={0} max={72} step={0.5} decimals={1} suffix={tr(m.hoursUnit)} />
              </Field>
            </div>
            {via.length > 0 || stops.length > 0 ? (
              <div className="mt-4 flex flex-col gap-2 text-[13px] text-ink-2">
                {via.length > 0 ? <p>{tr(m.viaPlaces, { places: via.map((id) => placeName(id, lang, true)).join(lang === 'ar' ? '، ' : ', ') })}</p> : null}
                {stops.length > 0 ? (
                  <p className="flex flex-wrap items-center gap-1.5">
                    <span>{tr(m.gatePassesNeeded)}</span>
                    {stops.map((stop) => (
                      <Badge key={stop.locationId} tone="info" size="sm">
                        {tr(documentType[stop.documentType])}
                      </Badge>
                    ))}
                  </p>
                ) : null}
              </div>
            ) : null}
          </Panel>

          <Panel title={tr(terms.cargo)}>
            <div className="flex flex-col gap-4">
              <div onBlur={() => touch('description')}>
                <BilingualInput
                  label={tr(m.cargoDescription)}
                  required="either"
                  value={state.description}
                  onChange={(description) => patch({ description })}
                  error={shown('description')}
                  hint={tr(m.oneLanguageHint)}
                />
              </div>
              <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-12">
                <Field label={tr(m.cargoTypeLabel)} required className="lg:col-span-3">
                  <Select
                    value={state.cargoType}
                    onChange={(value) => patch({ cargoType: value as CargoType })}
                    options={CARGO_TYPES.map((value) => ({ value, label: tr(cargoType[value]) }))}
                  />
                </Field>
                <Field label={tr(terms.weight)} required error={shown('weight')} className="lg:col-span-2">
                  <div onBlur={() => touch('weight')}>
                    <NumberInput
                      value={state.weightTons}
                      onChange={(weightTons) => patch({ weightTons })}
                      min={0}
                      max={200}
                      step={0.5}
                      decimals={2}
                      suffix={tr(terms.tonnes)}
                      disabled={locked}
                    />
                  </div>
                </Field>
                <Field label={tr(terms.volume)} className="lg:col-span-2">
                  <NumberInput value={state.volumeCbm} onChange={(volumeCbm) => patch({ volumeCbm })} min={0} max={500} step={1} decimals={1} suffix={tr(terms.cubicMetres)} />
                </Field>
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 lg:col-span-5">
                  <Field label={tr(terms.packages)}>
                    <NumberInput value={state.packages} onChange={(packages) => patch({ packages })} min={0} max={100000} step={1} />
                  </Field>
                  <Field label={tr(common.unit)}>
                    <Select
                      value={state.packageUnit}
                      onChange={(value) => patch({ packageUnit: value as PackageUnit })}
                      options={PACKAGE_UNITS.map((value) => ({ value, label: tr(packageUnit[value]) }))}
                    />
                  </Field>
                </div>
              </div>
            </div>
          </Panel>

          <Panel title={tr(m.schedulePanel)} subtitle={tr(m.omanTimeHint)}>
            {/* One date and 24-hour time each, in Oman time: the kit control gives the instant the store keeps. */}
            <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
              <Field label={tr(terms.pickup)} required error={shown('pickup')} hint={locked ? undefined : tr(m.timeEntryHint)}>
                <DateTimeInput
                  label={tr(terms.pickup)}
                  value={state.pickupAt}
                  disabled={locked}
                  invalid={Boolean(shown('pickup'))}
                  onChange={(pickupAt) => {
                    touch('pickup');
                    setPickup(pickupAt);
                  }}
                />
              </Field>
              <Field label={tr(terms.promisedDelivery)} required error={shown('promised')}>
                <DateTimeInput
                  label={tr(terms.promisedDelivery)}
                  value={state.promisedAt}
                  min={pickupDay || undefined}
                  invalid={Boolean(shown('promised'))}
                  onChange={(promisedAt) => {
                    touch('promised');
                    patch({ promisedAt, promisedEdited: true });
                  }}
                />
              </Field>
            </div>
            {suggestion ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-ink-2">
                <p>
                  {tr(m.suggestedDelivery, {
                    time: dateTime(suggestion),
                    driving: duration((state.hours ?? 0) * 60),
                    handling: duration(HANDLING_HOURS * 60),
                  })}
                </p>
                {state.promisedEdited && state.promisedAt !== suggestion ? (
                  <Button size="sm" variant="ghost" onClick={() => patch({ promisedAt: suggestion, promisedEdited: false })}>
                    {tr(m.useSuggestedTime)}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Panel>

          <Panel title={tr(m.chargesPanel)}>
            <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field
                label={tr(m.freightChargeNet)}
                hint={underContract ? tr(errorMessage('trip_under_contract')) : invoiced ? tr(errorMessage('trip_invoiced')) : tr(m.freightHint)}
                error={unreadable.freight ? tr(common.invalidAmount) : undefined}
              >
                <MoneyInput
                  value={underContract ? 0 : state.freight}
                  onChange={(value) => patch({ freight: value })}
                  onUnreadableChange={flagUnreadable('freight')}
                  disabled={underContract || invoiced}
                />
              </Field>
              <Field label={tr(terms.gateFees)} hint={tr(m.gateFeesHint)} error={unreadable.gateFees ? tr(common.invalidAmount) : undefined}>
                <MoneyInput
                  value={state.gateFees}
                  onChange={(value) => patch({ gateFees: value, gateFeesEdited: true })}
                  onUnreadableChange={flagUnreadable('gateFees')}
                />
              </Field>
              <Field label={tr(terms.otherCosts)} hint={tr(m.otherCostsHint)} error={unreadable.otherCosts ? tr(common.invalidAmount) : undefined}>
                <MoneyInput value={state.otherCosts} onChange={(otherCosts) => patch({ otherCosts })} onUnreadableChange={flagUnreadable('otherCosts')} />
              </Field>
            </div>
          </Panel>

          {editing ? null : (
            <Panel
              title={tr(m.assignmentPanel)}
              subtitle={tr(m.assignNowSubtitle)}
              actions={<Switch checked={state.assignNow} onChange={(assignNow) => patch({ assignNow })} label={tr(m.assignNow)} />}
            >
              {!state.assignNow ? (
                <p className="text-sm text-ink-2">{tr(m.assignLaterNote)}</p>
              ) : shipment ? (
                <AssignmentFields shipment={shipment} value={state.assignment} onChange={(assignment) => patch({ assignment })} showMissing={Boolean(touched.assignment)} />
              ) : (
                <Alert tone="info">{tr(m.assignNeedsRoute)}</Alert>
              )}
            </Panel>
          )}

          <Panel title={tr(m.specialInstructions)}>
            <BilingualInput label={tr(common.notes)} multiline value={state.notes} onChange={(notes) => patch({ notes })} hint={tr(m.notesHint)} />
          </Panel>
        </div>

        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
          <Panel title={tr(m.summaryPanel)}>
            <div className="flex flex-col gap-3" data-testid="trip-form-summary">
              {state.originId && state.destinationId && !sameEnds ? (
                <RouteLabel originId={state.originId} destinationId={state.destinationId} className="text-sm font-semibold text-ink" />
              ) : (
                <p className="text-sm text-ink-3">{tr(m.summaryNoRoute)}</p>
              )}
              <AmountRows
                rows={[
                  { label: tr(terms.distance), value: state.distanceKm ? tr(m.distanceKm, { n: formatQuantity(state.distanceKm, 1) }) : '—' },
                  { label: tr(m.drivingHours), value: state.hours ? duration(state.hours * 60) : '—' },
                  { label: tr(terms.pickup), value: pickupAt ? <span className="tabular">{dateTime(pickupAt)}</span> : '—' },
                  { label: tr(terms.promisedDelivery), value: promisedAt ? <span className="tabular">{dateTime(promisedAt)}</span> : '—' },
                  { label: tr(terms.weight), value: state.weightTons ? tr(m.weightTons, { n: formatQuantity(state.weightTons) }) : '—' },
                ]}
              />
              <div className="rounded-md border border-line bg-canvas px-3">
                <AmountRows
                  rows={
                    underContract
                      ? [{ label: tr(m.freightChargeNet), value: <span className="text-ink-2">{tr(terms.underContract)}</span> }]
                      : [
                          { label: tr(m.freightChargeNet), value: <Money value={totals.subtotal} /> },
                          { label: tr(common.vatPct, { rate: totals.ratePct }), value: <Money value={totals.vat} /> },
                          { label: tr(common.totalInclVat), value: <Money value={totals.total} />, strong: true },
                        ]
                  }
                />
              </div>
              {estimate ? (
                <AmountRows
                  rows={[
                    {
                      label: tr(m.fuelEstimate),
                      note: tr(estimate.fuelBasis === 'truck' ? terms.fuelBasisTruck : terms.fuelBasisFleet),
                      value: <Money value={estimate.fuel} />,
                    },
                    {
                      label: tr(terms.driverAllowance),
                      value: estimate.driverAllowance ? <Money value={estimate.driverAllowance} /> : <span className="text-ink-3">{tr(m.setOnAssignment)}</span>,
                    },
                    { label: tr(terms.gateFees), value: <Money value={estimate.gateFees} /> },
                    ...(estimate.otherCosts ? [{ label: tr(terms.otherCosts), value: <Money value={estimate.otherCosts} /> }] : []),
                    ...(canSeeFinance
                      ? [
                          { label: tr(terms.maintenanceAllocation), value: <Money value={estimate.maintenanceAllocation} /> },
                          { label: tr(terms.totalCost), value: <Money value={estimate.totalCost} />, strong: true },
                          ...(underContract
                            ? []
                            : [
                                {
                                  label: (
                                    <span className="inline-flex flex-wrap items-baseline gap-2">
                                      {tr(m.expectedMargin)}
                                      {estimate.marginPct !== null ? <span className="num font-normal text-ink-2">{pct(estimate.marginPct)}</span> : null}
                                    </span>
                                  ),
                                  value: <Money value={estimate.margin} />,
                                  strong: true,
                                },
                              ]),
                        ]
                      : []),
                  ]}
                />
              ) : null}
            </div>
          </Panel>

          <div className="flex flex-col gap-2">
            <Button type="submit" variant="primary" size="lg" block disabled={invalid} loading={saving} data-testid="trip-form-submit">
              {editing ? tr(common.saveChanges) : tr(m.bookShipment)}
            </Button>
            {/* Cancelling a new shipment throws its draft away; leaving by any other way keeps it for later. */}
            <LinkButton to={backTo} block onClick={() => clearDraft(draftKey)}>
              {tr(common.cancel)}
            </LinkButton>
            {invalid ? (
              <p className="text-[13px] text-ink-2" data-testid="trip-form-missing">
                {tr(m.stillNeeded, { fields: missing.join(lang === 'ar' ? '، ' : ', ') })}
              </p>
            ) : null}
          </div>
        </aside>
      </form>
    </>
  );
}
