/**
 * Route manifest of the fleet module: vehicles & trailers, the vehicle file,
 * the drivers registry, fuel fill-up logs and the workshop.
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { FLEET_COST_ROLES } from './lib';

const FleetPage = lazy(() => import('./FleetPage'));
const VehiclePage = lazy(() => import('./VehiclePage'));
const DriversPage = lazy(() => import('./DriversPage'));
const FuelPage = lazy(() => import('./FuelPage'));
const WorkshopPage = lazy(() => import('./WorkshopPage'));

export const routes: WorkspaceRoute[] = [
  { path: 'fleet', element: <FleetPage /> },
  { path: 'fleet/:id', element: <VehiclePage /> },
  { path: 'drivers', element: <DriversPage /> },
  // Fuel and maintenance money is for the fleet roles and the freight accountant.
  { path: 'fuel', element: <FuelPage />, roles: FLEET_COST_ROLES },
  { path: 'workshop', element: <WorkshopPage />, roles: FLEET_COST_ROLES },
];
