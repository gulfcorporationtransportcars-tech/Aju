/**
 * Route manifest of the fleet module: vehicles & trailers, the vehicle file,
 * the drivers registry, fuel fill-up logs and the workshop.
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { FLEET_COST_ROLES } from './lib';

const FleetPage = lazy(() => import('./FleetPage'));

export const routes: WorkspaceRoute[] = [
  { path: 'fleet', element: <FleetPage /> },
];

void FLEET_COST_ROLES;
