/**
 * One place that runs a trip's next steps, whichever screen asks for them:
 * the board cards, the list rows and the trip detail header all call
 * `run(action, trip)` and render `dialogs` once. The legal actions themselves
 * come from the data layer's `tripNextActions`.
 */
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import { ConfirmDialog, useToast } from '@/core/ui';
import { errorMessage, unassignTrip, useLogistics, type Trip, type TripAction } from '@/sectors/logistics/data';
import { wholeCode } from '../lib';
import { m } from '../messages';
import { AdvanceDialog } from './AdvanceDialog';
import { AssignDialog } from './AssignDialog';
import { CancelDialog } from './CancelDialog';
import { CostsDialog } from './CostsDialog';
import { DispatchDialog } from './DispatchDialog';
import { PodDialog } from './PodDialog';
import { WaybillPreview } from './WaybillDocument';

/** A pipeline step, or one of the two side actions every trip screen offers. */
export type TripDialogKind = TripAction | 'print' | 'costs';

export interface TripActionsApi {
  /** Open the dialog for an action on a trip. */
  run: (kind: TripDialogKind, trip: Pick<Trip, 'id'>) => void;
  /** Render once, anywhere in the page. */
  dialogs: ReactNode;
}

export function useTripActions(): TripActionsApi {
  const { tr } = useI18n();
  const toast = useToast();
  const [active, setActive] = useState<{ kind: TripDialogKind; tripId: string } | null>(null);
  const trip = useLogistics((state) => (active ? state.trips.find((candidate) => candidate.id === active.tripId) : undefined));

  const run = useCallback((kind: TripDialogKind, target: Pick<Trip, 'id'>) => setActive({ kind, tripId: target.id }), []);
  const close = useCallback(() => setActive(null), []);

  const kind = active?.kind;
  const dialogs = useMemo(() => {
    if (!trip || !kind) return null;
    const removeAssignment = () => {
      const result = unassignTrip(trip.id);
      close();
      if (result.ok) toast.success(tr(m.assignmentRemoved, { waybill: wholeCode(trip.waybillNo) }));
      else toast.error(tr(errorMessage(result.error)));
    };
    switch (kind) {
      case 'assign':
        return <AssignDialog trip={trip} open onClose={close} />;
      case 'dispatch':
        return <DispatchDialog trip={trip} open onClose={close} onChangeAssignment={() => setActive({ kind: 'assign', tripId: trip.id })} />;
      case 'depart':
        return <AdvanceDialog trip={trip} target="in_transit" open onClose={close} />;
      case 'checkpoint':
        return <AdvanceDialog trip={trip} target="at_checkpoint" open onClose={close} />;
      case 'deliver':
        return <PodDialog trip={trip} open onClose={close} />;
      case 'cancel':
        return <CancelDialog trip={trip} open onClose={close} />;
      case 'costs':
        return <CostsDialog trip={trip} open onClose={close} />;
      case 'unassign':
        return (
          <ConfirmDialog
            open
            title={tr(m.unassignConfirmTitle, { waybill: trip.waybillNo })}
            message={tr(m.unassignConfirmBody)}
            confirmLabel={tr(m.removeAssignment)}
            onCancel={close}
            onConfirm={removeAssignment}
          />
        );
      case 'print':
        return <WaybillPreview tripId={trip.id} onClose={close} />;
    }
  }, [trip, kind, close, toast, tr]);

  return useMemo(() => ({ run, dialogs }), [run, dialogs]);
}
