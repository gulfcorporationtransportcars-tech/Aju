/**
 * One chart colour per workspace on every chart of the portal, so a sector is
 * the same colour in the finance charts and in the audit activity chart.
 * The three sectors take the first three identity slots in their usual order;
 * the group's own activity takes the fourth.
 */
import type { ChartColor } from '@/core/charts';
import type { WorkspaceId } from '@/core/types';

export const WORKSPACE_CHART_COLOR: Record<WorkspaceId, ChartColor> = {
  logistics: 1,
  construction: 2,
  restaurant: 3,
  group: 4,
};
