/**
 * Route manifest of the trips module: trips & dispatch, new shipment (also
 * the edit form of an undelivered trip, as `trips/new?edit=<tripId>`), trip
 * detail and the waybill register.
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { LOGISTICS_ROLES } from '@/sectors/logistics/data';

const TripsPage = lazy(() => import('./TripsPage'));
const TripFormPage = lazy(() => import('./TripFormPage'));
const TripDetailPage = lazy(() => import('./TripDetailPage'));
const WaybillsPage = lazy(() => import('./WaybillsPage'));

export const routes: WorkspaceRoute[] = [
  { path: 'trips', element: <TripsPage /> },
  // Booking is for the roles the store lets create a trip: the logistics manager and the dispatcher.
  { path: 'trips/new', element: <TripFormPage />, roles: LOGISTICS_ROLES.trips },
  { path: 'trips/:id', element: <TripDetailPage /> },
  { path: 'waybills', element: <WaybillsPage /> },
];
