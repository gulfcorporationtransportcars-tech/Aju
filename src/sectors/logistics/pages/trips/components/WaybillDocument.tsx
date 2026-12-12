/**
 * The printable waybill / delivery note of a trip: a bilingual A4 sheet with
 * shipper and consignee, the cargo, vehicle and driver, the route, special
 * instructions, a QR code for the public tracking page and three signature
 * boxes. Once the proof of delivery is recorded, the receiver's box carries
 * the captured signature.
 */
import type { CSSProperties, ReactNode } from 'react';
import { findUser } from '@/core/auth';
import { formatDate, formatDateTime } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { Bi, DocKeyValues, DocSection, DocTable, DocumentSheet, PrintPreview, type BiText, type DocTableColumn } from '@/core/print';
import type { ISODate, ISODateTime } from '@/core/types';
import {
  cargoType,
  getLocation,
  packageUnit,
  podCondition,
  terms,
  trackingPath,
  tripResources,
  tripStatus,
  useLogistics,
  useLogisticsQuery,
  vehicleType,
  type Client,
  type Driver,
  type Party,
  type Trip,
  type Vehicle,
} from '@/sectors/logistics/data';
import { formatQuantity } from '../lib';
import { doc } from '../messages';

/** Absolute URL of the public tracking page — what the QR code on the waybill encodes. */
export function trackingUrl(trip: Pick<Trip, 'trackingCode'>): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}${trackingPath(trip)}`;
}

const num = (value: string | number) => <span className="doc-num">{value}</span>;
/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (value: ISODate | ISODateTime) => num(formatDate(value, 'en', 'short'));
const dayTime = (value: ISODateTime) => num(formatDateTime(value, 'en', 'short'));
const dash = <span className="doc-num">—</span>;

/** Text entered once is stored in both languages: print it once, in its own direction. */
function biOrPlain(en: string, ar: string): ReactNode {
  if (!en && !ar) return dash;
  return en === ar || !en || !ar ? <span dir="auto">{en || ar}</span> : <Bi en={en} ar={ar} />;
}

function partyLines(party: Party): ReactNode[] {
  return [
    <Bi en={party.name_en} ar={party.name_ar} />,
    ...(party.address_en || party.address_ar ? [biOrPlain(party.address_en, party.address_ar)] : []),
    ...(party.phone ? [num(party.phone)] : []),
  ];
}

function SignatureBox({ caption, name, image }: { caption: BiText; name?: ReactNode; image?: string | null }) {
  return (
    <div className="doc-signature" style={{ position: 'relative' }}>
      {image ? (
        // Paper is fixed left-to-right, so the signature sits on the left of its box in both languages.
        <img
          src={image}
          alt=""
          style={{ position: 'absolute', top: '0.5mm', left: 0, height: '11mm', maxWidth: '100%', objectFit: 'contain', objectPosition: 'left bottom' }}
        />
      ) : null}
      <Bi className="doc-signature__caption" en={caption.en} ar={caption.ar} />
      {name ? <div style={{ fontSize: '7.5pt', lineHeight: 1.4, marginTop: '0.5mm' }}>{name}</div> : null}
    </div>
  );
}

export interface WaybillSheetProps {
  trip: Trip;
  client: Client | undefined;
  truck: Vehicle | undefined;
  trailer: Vehicle | undefined;
  driver: Driver | undefined;
}

interface CargoLine {
  description_en: string;
  description_ar: string;
  packages: number;
  unit: BiText;
  weightTons: number;
  volumeCbm: number;
}

const cargoColumns: readonly DocTableColumn<CargoLine>[] = [
  { key: 'no', header: doc.lineNo, cell: (_line, index) => num(index + 1), width: '8mm' },
  { key: 'en', header: { en: doc.cargoDescription.en, ar: '' }, cell: (line) => line.description_en },
  { key: 'ar', header: { en: '', ar: doc.cargoDescription.ar }, cell: (line) => line.description_ar, align: 'end' },
  {
    key: 'packages',
    header: doc.packages,
    cell: (line) =>
      line.packages > 0 ? (
        <>
          {num(formatQuantity(line.packages, 0))} <Bi en={line.unit.en} ar={line.unit.ar} className="bi--inline" />
        </>
      ) : (
        dash
      ),
    width: '32mm',
  },
  { key: 'weight', header: doc.weightTons, cell: (line) => num(formatQuantity(line.weightTons)), align: 'end', width: '22mm' },
  { key: 'volume', header: doc.volumeCbm, cell: (line) => (line.volumeCbm > 0 ? num(formatQuantity(line.volumeCbm)) : dash), align: 'end', width: '22mm' },
];

const vehicleCell = (vehicle: Vehicle | undefined): ReactNode =>
  vehicle ? (
    <>
      {num(vehicle.plate_en)} <Bi en={vehicleType[vehicle.type].en} ar={vehicleType[vehicle.type].ar} />
    </>
  ) : (
    dash
  );

/** The A4 sheet. Pure: everything it prints comes in through its props. */
export function WaybillSheet({ trip, client, truck, trailer, driver }: WaybillSheetProps) {
  const origin = getLocation(trip.originId);
  const destination = getLocation(trip.destinationId);
  const dispatchedBy = findUser(trip.statusHistory.find((event) => event.status === 'dispatched')?.by);
  const pod = trip.pod;
  const lines: CargoLine[] = [
    {
      description_en: trip.cargo.description_en,
      description_ar: trip.cargo.description_ar,
      packages: trip.cargo.packages,
      unit: packageUnit[trip.cargo.packageUnit],
      weightTons: trip.cargo.weightTons,
      volumeCbm: trip.cargo.volumeCbm,
    },
  ];
  return (
    <DocumentSheet
      title={doc.title}
      number={trip.waybillNo}
      status={tripStatus[trip.status]}
      meta={[
        { label: doc.waybillDate, value: day(trip.createdAt) },
        { label: doc.loadingTime, value: dayTime(trip.pickupAt) },
        { label: doc.deliveryDue, value: dayTime(trip.promisedDeliveryAt) },
        { label: terms.client, value: client ? <Bi en={client.name_en} ar={client.name_ar} /> : dash },
        { label: terms.trackingCode, value: num(trip.trackingCode) },
        { label: doc.deliveredAt, value: trip.deliveredAt ? dayTime(trip.deliveredAt) : dash },
      ]}
      parties={[
        { heading: terms.shipper, lines: partyLines(trip.shipper) },
        { heading: terms.consignee, lines: partyLines(trip.consignee) },
      ]}
      notes={doc.conditions}
      qr={{ value: trackingUrl(trip), caption: doc.qrCaption }}
    >
      <DocTable columns={cargoColumns} rows={lines} rowKey={(_line, index) => String(index)} />

      <DocSection heading={doc.transportDetails}>
        <DocKeyValues
          columns={4}
          items={[
            { label: terms.truck, value: vehicleCell(truck) },
            { label: terms.trailer, value: vehicleCell(trailer) },
            { label: terms.driver, value: driver ? <Bi en={driver.name_en} ar={driver.name_ar} /> : dash },
            { label: doc.licenceNo, value: driver ? num(driver.licenseNo) : dash },
            { label: doc.from, value: origin ? <Bi en={origin.name_en} ar={origin.name_ar} /> : num(trip.originId) },
            { label: doc.to, value: destination ? <Bi en={destination.name_en} ar={destination.name_ar} /> : num(trip.destinationId) },
            { label: terms.distance, value: <Bi en={`${formatQuantity(trip.distanceKm, 1)} km`} ar={`${formatQuantity(trip.distanceKm, 1)} كم`} /> },
            { label: doc.cargoType, value: <Bi en={cargoType[trip.cargo.type].en} ar={cargoType[trip.cargo.type].ar} /> },
          ]}
        />
      </DocSection>

      {trip.notes_en || trip.notes_ar ? (
        <DocSection heading={doc.specialInstructions}>
          <p style={{ whiteSpace: 'pre-line' }}>{biOrPlain(trip.notes_en, trip.notes_ar)}</p>
        </DocSection>
      ) : null}

      {pod ? (
        <DocSection heading={terms.proofOfDelivery}>
          <DocKeyValues
            columns={4}
            items={[
              { label: terms.receivedBy, value: biOrPlain(pod.receiverName_en, pod.receiverName_ar) },
              { label: doc.receiverId, value: pod.receiverId ? num(pod.receiverId) : dash },
              { label: doc.receivedAt, value: dayTime(pod.receivedAt) },
              { label: doc.condition, value: <Bi en={podCondition[pod.condition].en} ar={podCondition[pod.condition].ar} /> },
              ...(pod.remarks_en || pod.remarks_ar ? [{ label: doc.remarks, value: biOrPlain(pod.remarks_en, pod.remarks_ar) }] : []),
            ]}
          />
        </DocSection>
      ) : null}

      {/* Signature boxes are laid out here rather than through the sheet's `signatures` prop so the receiver's box can carry the captured signature. */}
      <div className="doc-signatures" style={{ '--doc-cols': 3, breakInside: 'avoid', pageBreakInside: 'avoid' } as CSSProperties}>
        <SignatureBox caption={doc.signDispatcher} name={dispatchedBy ? <Bi en={dispatchedBy.name_en} ar={dispatchedBy.name_ar} /> : undefined} />
        <SignatureBox caption={doc.signDriver} name={driver ? <Bi en={driver.name_en} ar={driver.name_ar} /> : undefined} />
        <SignatureBox
          caption={doc.signReceiver}
          image={pod?.signature}
          name={pod ? biOrPlain(pod.receiverName_en, pod.receiverName_ar) : undefined}
        />
      </div>
    </DocumentSheet>
  );
}

/** Print preview of a trip's waybill. Renders nothing until a trip id is given. */
export function WaybillPreview({ tripId, onClose }: { tripId: string | null; onClose: () => void }) {
  const { tr } = useI18n();
  const trip = useLogistics((state) => (tripId ? state.trips.find((candidate) => candidate.id === tripId) : undefined));
  const client = useLogistics((state) => (trip ? state.clients.find((candidate) => candidate.id === trip.clientId) : undefined));
  const resources = useLogisticsQuery((data) => (trip ? tripResources(data, trip) : null), [trip]);
  return (
    <PrintPreview
      open={Boolean(trip)}
      onClose={onClose}
      title={trip ? `${tr(terms.waybill)} ${trip.waybillNo}` : ''}
      fileName={trip?.waybillNo}
    >
      {trip ? <WaybillSheet trip={trip} client={client} truck={resources?.truck} trailer={resources?.trailer} driver={resources?.driver} /> : null}
    </PrintPreview>
  );
}
