/**
 * The "more" menu of a trip on the board, in the list, in the waybill
 * register and on the detail page: the remaining legal steps (for roles that
 * may run them), then open / print / copy tracking link, then cancel.
 */
import { useNavigate } from 'react-router-dom';
import {
  Ban,
  Eye,
  Link2,
  MapPin,
  MoreHorizontal,
  PackageCheck,
  Pencil,
  Printer,
  Route,
  Send,
  SquareArrowOutUpRight,
  UserMinus,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { DropdownMenu, IconButton, useToast, type MenuItem } from '@/core/ui';
import { isOpenTrip, trackingPath, tripAction, tripNextActions, type Trip, type TripAction } from '@/sectors/logistics/data';
import { copyText } from '../lib';
import { m } from '../messages';
import type { TripActionsApi } from './TripActions';
import { trackingUrl } from './WaybillDocument';

export const TRIP_ACTION_ICON: Record<TripAction, LucideIcon> = {
  assign: UserPlus,
  unassign: UserMinus,
  dispatch: Send,
  depart: Route,
  checkpoint: MapPin,
  deliver: PackageCheck,
  cancel: Ban,
};

/** Copy a trip's public tracking link and say so. */
export function useCopyTrackingLink(): (trip: Pick<Trip, 'trackingCode'>) => void {
  const { tr } = useI18n();
  const toast = useToast();
  return (trip) => {
    const url = trackingUrl(trip);
    void copyText(url).then((copied) => {
      if (copied) toast.success(tr(m.trackingLinkCopied), { description: url });
      else toast.warn(tr(m.trackingLinkNotCopied), { description: url, durationMs: 12000 });
    });
  };
}

export interface TripMenuProps {
  trip: Trip;
  actions: TripActionsApi;
  canOperate: boolean;
  /** Actions already offered as buttons next to the menu. */
  exclude?: readonly TripAction[];
  /** Leave out "Open trip" (on the trip's own page). */
  hideOpen?: boolean;
  /** Add "Open tracking page" (the detail page offers it). */
  showTrackingPage?: boolean;
  size?: 'sm' | 'md';
}

export function TripMenu({ trip, actions, canOperate, exclude = [], hideOpen = false, showTrackingPage = false, size = 'sm' }: TripMenuProps) {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const copyLink = useCopyTrackingLink();
  const legal = canOperate ? tripNextActions(trip) : [];

  const items: MenuItem[] = [
    ...legal
      .filter((action) => action !== 'cancel' && !exclude.includes(action))
      .map((action): MenuItem => ({
        id: action,
        label: tr(tripAction[action]),
        icon: TRIP_ACTION_ICON[action],
        onSelect: () => actions.run(action, trip),
        testId: `trip-menu-${action}`,
      })),
    {
      id: 'edit',
      label: tr(m.editShipment),
      icon: Pencil,
      hidden: !canOperate || !isOpenTrip(trip),
      onSelect: () => navigate(`${path('trips/new')}?edit=${encodeURIComponent(trip.id)}`),
      testId: 'trip-menu-edit',
    },
    { separator: true },
    { id: 'open', label: tr(m.openTrip), icon: Eye, hidden: hideOpen, onSelect: () => navigate(path(`trips/${trip.id}`)), testId: 'trip-menu-open' },
    { id: 'print', label: tr(m.printWaybill), icon: Printer, onSelect: () => actions.run('print', trip), testId: 'trip-menu-print' },
    { id: 'copy', label: tr(m.copyTrackingLink), icon: Link2, onSelect: () => copyLink(trip), testId: 'trip-menu-copy' },
    {
      id: 'track',
      label: tr(m.openTrackingPage),
      icon: SquareArrowOutUpRight,
      hidden: !showTrackingPage,
      onSelect: () => window.open(trackingPath(trip), '_blank', 'noopener'),
      testId: 'trip-menu-track',
    },
    { separator: true },
    {
      id: 'cancel',
      label: tr(tripAction.cancel),
      icon: Ban,
      tone: 'danger',
      hidden: !legal.includes('cancel'),
      onSelect: () => actions.run('cancel', trip),
      testId: 'trip-menu-cancel',
    },
  ];

  return (
    <DropdownMenu
      label={tr(m.moreActionsFor, { waybill: trip.waybillNo })}
      items={items}
      trigger={<IconButton icon={MoreHorizontal} label={tr(m.moreActionsFor, { waybill: trip.waybillNo })} size={size} />}
    />
  );
}
