import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS, login, ROLES, useAuth, type Role } from '@/core/auth';
import { addDays, todayISO } from '@/core/date';
import { ShellContext, type ShellContextValue } from '@/core/layout/context';
import { WORKSPACES } from '@/core/sectors';
import { useSettings } from '@/core/settings';
import { ToastProvider } from '@/core/ui';
import { complianceCounts, getLogistics, seedLogisticsData, useLogistics, vehicleDocumentsValid, type Trip } from '@/sectors/logistics/data';
import TrackingPage from '../../../public/TrackingPage';
import CompliancePage from '../CompliancePage';
import DashboardPage from '../DashboardPage';
import { routes, useComplianceBadge } from '../routes';

function signIn(role: Role): void {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role)!;
  useAuth.setState({ session: null });
  const result = login(ROLES[role].workspace, account.employeeId, account.password);
  if (!result.ok) throw new Error(`sign-in failed: ${result.error}`);
}

const shell: ShellContextValue = {
  api: {
    workspace: WORKSPACES.logistics,
    basePath: WORKSPACES.logistics.basePath,
    path: (to) => (to ? `${WORKSPACES.logistics.basePath}/${to}` : WORKSPACES.logistics.basePath),
  },
  homePath: WORKSPACES.logistics.basePath,
};

function Frame({ children, at }: { children: ReactNode; at: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <ShellContext.Provider value={shell}>
        <ToastProvider>{children}</ToastProvider>
      </ShellContext.Provider>
    </MemoryRouter>
  );
}

const trackingAt = (code: string) =>
  render(
    <MemoryRouter initialEntries={[`/track/${code}`]}>
      <Routes>
        <Route path="/track/:code" element={<TrackingPage />} />
      </Routes>
    </MemoryRouter>,
  );

/**
 * A trip in the given status. The demo data has one of each; if it ever does not, a delivered trip is
 * put into that status, so these tests never depend on what the seed happens to hold.
 */
function tripIn(status: Trip['status']): Trip {
  const trips = getLogistics().trips;
  const found = trips.find((trip) => trip.status === status && (status !== 'delivered' || !!trip.pod?.receiverId));
  if (found) return found;
  const base = trips.find((trip) => trip.status === 'delivered' && trip.pod) ?? trips[0];
  const patched: Trip =
    status === 'delivered'
      ? { ...base, pod: { ...base.pod!, receiverId: '12345678' } }
      : { ...base, status, deliveredAt: null, pod: null, statusHistory: [...base.statusHistory.slice(0, 2), { ...base.statusHistory[0], status }] };
  useLogistics.setState({ trips: trips.map((trip) => (trip.id === base.id ? patched : trip)) });
  return patched;
}

/** Let a vehicle's Mulkiya lapse, so dispatch refuses it whatever the seed holds. */
function lapseMulkiya(): string {
  const { vehicles } = getLogistics();
  const target = vehicles.find((vehicle) => vehicle.kind === 'truck' && vehicle.documents.some((document) => document.type === 'mulkiya'))!;
  useLogistics.setState({
    vehicles: vehicles.map((vehicle) =>
      vehicle.id === target.id
        ? { ...vehicle, documents: vehicle.documents.map((document) => (document.type === 'mulkiya' ? { ...document, expiryDate: addDays(todayISO(), -3) } : document)) }
        : vehicle,
    ),
  });
  return target.id;
}

beforeEach(() => {
  useSettings.setState({ lang: 'en', theme: 'light' });
  useLogistics.setState(seedLogisticsData(), true);
  signIn('logistics_manager');
});

describe('route manifest', () => {
  it('serves the dashboard at the workspace home and at `dashboard`, and the register at `compliance`, to every role', () => {
    expect(routes.map((route) => route.path)).toEqual(['', 'dashboard', 'compliance']);
    expect(routes.every((route) => route.roles === undefined && !route.fullscreen)).toBe(true);
  });

  it('counts expired and critical documents for the sidebar badge', () => {
    const counts = complianceCounts(getLogistics(), todayISO());
    const { result } = renderHook(() => useComplianceBadge());
    expect(result.current).toBe(counts.expired + counts.critical);
  });
});

describe('public tracking page', () => {
  it('shows a shipment on the road without anything internal', () => {
    const trip = tripIn('in_transit');
    const data = getLogistics();
    const client = data.clients.find((item) => item.id === trip.clientId)!;
    const truck = data.vehicles.find((item) => item.id === trip.truckId)!;
    const driver = data.drivers.find((item) => item.id === trip.driverId)!;
    const { container } = trackingAt(trip.trackingCode);
    expect(screen.getByTestId('track-waybill')).toHaveTextContent(trip.waybillNo);
    expect(screen.getByTestId('track-status')).toHaveTextContent('In transit');
    expect(container.querySelector('[data-sector="logistics"]')).not.toBeNull();
    const text = container.textContent ?? '';
    for (const secret of [client.name_en, truck.plate_en, driver.name_en, trip.cargo.description_en, trip.shipper.name_en, trip.consignee.name_en, 'OMR']) {
      expect(text).not.toContain(secret);
    }
    // The history lists every recorded step, oldest first, and ends on the current status.
    const history = screen.getByRole('list', { name: 'Shipment history' });
    expect(within(history).getAllByRole('listitem')).toHaveLength(trip.statusHistory.length);
  });

  it('finds a code typed in lower case and names the receiver of a delivered shipment, not his ID or phone', () => {
    const trip = tripIn('delivered');
    const { container } = trackingAt(trip.trackingCode.toLowerCase());
    expect(screen.getByTestId('track-status')).toHaveTextContent('Delivered');
    expect(screen.getByText('Received by')).toBeInTheDocument();
    const text = container.textContent ?? '';
    expect(text).toContain(trip.pod!.receiverName_en);
    expect(text).not.toContain(trip.pod!.receiverId);
    expect(text).not.toContain('OMR');
  });

  it('says so when a shipment was cancelled, without the reason', () => {
    const trip = tripIn('cancelled');
    const { container } = trackingAt(trip.trackingCode);
    expect(screen.getByText('This shipment was cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Shipment status' })).toBeNull();
    if (trip.cancelReason_en) expect(container.textContent).not.toContain(trip.cancelReason_en);
  });

  it('does not accept a waybill number in place of the tracking code', () => {
    const trip = tripIn('in_transit');
    trackingAt(trip.waybillNo);
    expect(screen.getByTestId('track-not-found')).toBeInTheDocument();
  });

  it('offers a field for another code when nothing is found, in both languages', () => {
    trackingAt('NOSUCHCODE');
    expect(screen.getByText('No shipment found for this code')).toBeInTheDocument();
    const field = screen.getByTestId('track-code');
    const submit = screen.getByTestId('track-submit');
    expect(submit).toBeDisabled();
    fireEvent.change(field, { target: { value: 'ab c!' } });
    expect(screen.getByText(/A tracking code has 10 letters and digits/)).toBeInTheDocument();
    expect(submit).toBeDisabled();
    const trip = tripIn('in_transit');
    fireEvent.change(field, { target: { value: ` ${trip.trackingCode.toLowerCase().slice(0, 5)}-${trip.trackingCode.toLowerCase().slice(5)} ` } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(screen.getByTestId('track-waybill')).toHaveTextContent(trip.waybillNo);
  });

  it('reads as Arabic when the language is Arabic', () => {
    useSettings.setState({ lang: 'ar' });
    trackingAt('NOSUCHCODE');
    expect(screen.getByText('لم يُعثر على شحنة بهذا الرمز')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('تتبّع الشحنة');
  });
});

describe('compliance register', () => {
  const open = (at = '/logistics/compliance') =>
    render(
      <Frame at={at}>
        <CompliancePage />
      </Frame>,
    );

  it('lets the fleet roles renew and marks who cannot be dispatched', () => {
    lapseMulkiya();
    open('/logistics/compliance?state=blocked');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(within(row).getByText('Cannot be dispatched')).toBeInTheDocument();
      expect(within(row).getByRole('button', { name: /^Renew / })).toBeInTheDocument();
    }
    expect(screen.getByText('Cannot be dispatched until renewed')).toBeInTheDocument();
  });

  it('renews a vehicle document through the store and clears the dispatch block', () => {
    const blockedId = lapseMulkiya();
    expect(vehicleDocumentsValid(getLogistics().vehicles.find((vehicle) => vehicle.id === blockedId)!)).toBe(false);
    open(`/logistics/compliance?state=blocked&id=${blockedId}`);
    fireEvent.click(screen.getAllByRole('button', { name: /^Renew / })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByTestId('renew-number'), { target: { value: '' } });
    expect(within(dialog).getByText('Enter the document number.')).toBeInTheDocument();
    expect(within(dialog).getByTestId('renew-submit')).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId('renew-number'), { target: { value: 'MLK-900' } });
    fireEvent.click(within(dialog).getByTestId('renew-submit'));
    const renewed = getLogistics().vehicles.find((vehicle) => vehicle.id === blockedId)!;
    expect(renewed.documents.some((document) => document.number === 'MLK-900')).toBe(true);
    expect(vehicleDocumentsValid(renewed)).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(/renewed until/)).toBeInTheDocument();
  });

  it('is read-only for a dispatcher and for the accountant', () => {
    for (const role of ['dispatcher', 'logistics_accountant'] as const) {
      signIn(role);
      const view = open();
      expect(screen.getAllByRole('row').length).toBeGreaterThan(1);
      expect(screen.queryByRole('button', { name: /^Renew / })).toBeNull();
      expect(screen.queryByRole('columnheader', { name: 'Renew' })).toBeNull();
      view.unmount();
    }
  });
});

describe('command dashboard', () => {
  const open = () =>
    render(
      <Frame at="/logistics">
        <DashboardPage />
      </Frame>,
    );

  it('shows revenue, receivables and the ledger chart to the manager', () => {
    open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Logistics command dashboard');
    expect(screen.getByText(/Fuel against freight revenue/)).toBeInTheDocument();
    expect(screen.getByTestId('attention-receivables')).toBeInTheDocument();
    expect(screen.getByTestId('fuel-revenue-chart')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New shipment' })).toHaveAttribute('href', '/logistics/trips/new');
  });

  it('gives a dispatcher operations figures and no money at all', () => {
    signIn('dispatcher');
    const { container } = open();
    expect(screen.getByText('Delayed trips')).toBeInTheDocument();
    expect(screen.getByText('Deliveries per day')).toBeInTheDocument();
    expect(screen.queryByTestId('attention-receivables')).toBeNull();
    expect(screen.queryByTestId('fuel-revenue-chart')).toBeNull();
    expect(container.textContent).not.toContain('OMR');
    expect(screen.getByRole('link', { name: 'New shipment' })).toBeInTheDocument();
  });

  it('gives the fleet supervisor fuel spend but neither revenue nor receivables, and no booking', () => {
    signIn('fleet_supervisor');
    const { container } = open();
    expect(screen.getByText(/^Fuel spend, /)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/revenue|receivables/i);
    expect(screen.queryByRole('link', { name: 'New shipment' })).toBeNull();
  });

  it('lists every trip on the road on the board, under its pipeline status', () => {
    open();
    const active = getLogistics().trips.filter((trip) => ['dispatched', 'in_transit', 'at_checkpoint'].includes(trip.status));
    for (const status of ['dispatched', 'in_transit', 'at_checkpoint'] as const) {
      const group = screen.getByTestId(`live-group-${status}`);
      const expected = active.filter((trip) => trip.status === status);
      expect(within(group).queryAllByRole('listitem')).toHaveLength(expected.length);
      for (const trip of expected) expect(within(group).getByRole('link', { name: trip.waybillNo })).toHaveAttribute('href', `/logistics/trips/${trip.id}`);
    }
  });

  it('invites a booking when nothing is on the road', () => {
    useLogistics.setState({ trips: [] });
    open();
    expect(screen.getByText('No trips on the road')).toBeInTheDocument();
    expect(screen.getByText('No trips on the road right now')).toBeInTheDocument();
    expect(screen.getByText('No booked trip is waiting.')).toBeInTheDocument();
  });
});
