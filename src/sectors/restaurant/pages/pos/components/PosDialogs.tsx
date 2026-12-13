/**
 * The one place where the ordering screen opens the checkout dialogs.
 *
 * `usePosDialogs()` gives `openDialog(kind, orderId, lineId?)` — the single handler behind the cart's Pay,
 * Discount, Split bill, Merge / move table and Print bill buttons, the Void button of a sent line, and Cancel
 * order when the order needs approval. `<PosDialogs>` mounts the matching component of `pages/pos/checkout/`.
 *
 * A dialog keeps its own `orderId` for as long as it is open: the cart lets go of an order the moment it is paid,
 * voided or merged, while the dialog may still be showing the receipt or the result.
 */
import { useCallback, useMemo, useState } from 'react';
import { BillPreview, CheckoutModal, DiscountModal, MergeTablesModal, SplitBillModal, VoidLineModal, VoidOrderModal } from '../checkout';

export type CheckoutKind = 'pay' | 'discount' | 'voidLine' | 'voidOrder' | 'split' | 'merge' | 'bill';

export interface PosDialogState {
  kind: CheckoutKind;
  orderId: string;
  /** Only for `voidLine`. */
  lineId?: string;
  /** Counts the openings, so every opening mounts a fresh dialog (no state left over from the last order). */
  opening: number;
}

export interface PosDialogsApi {
  /** The dialog on screen (kept while it animates out). */
  dialog: PosDialogState | null;
  open: boolean;
  openDialog: (kind: CheckoutKind, orderId: string, lineId?: string) => void;
  closeDialog: () => void;
}

export function usePosDialogs(): PosDialogsApi {
  const [dialog, setDialog] = useState<PosDialogState | null>(null);
  const [open, setOpen] = useState(false);
  const openDialog = useCallback((kind: CheckoutKind, orderId: string, lineId?: string) => {
    setDialog((current) => ({ kind, orderId, ...(lineId ? { lineId } : {}), opening: (current?.opening ?? 0) + 1 }));
    setOpen(true);
  }, []);
  const closeDialog = useCallback(() => setOpen(false), []);
  return useMemo(() => ({ dialog, open, openDialog, closeDialog }), [dialog, open, openDialog, closeDialog]);
}

export interface PosDialogsProps extends Pick<PosDialogsApi, 'dialog' | 'open' | 'closeDialog'> {
  /** Bring another open order into the cart (the next bill of a table after a payment). */
  onShowOrder?: (orderId: string) => void;
}

export function PosDialogs({ dialog, open, closeDialog, onShowOrder }: PosDialogsProps) {
  if (!dialog) return null;
  const { opening, orderId, lineId } = dialog;
  const shared = { orderId, open, onClose: closeDialog, ...(onShowOrder ? { onShowOrder } : {}) };
  switch (dialog.kind) {
    case 'pay':
      return <CheckoutModal key={opening} {...shared} />;
    case 'discount':
      return <DiscountModal key={opening} {...shared} />;
    case 'voidOrder':
      return <VoidOrderModal key={opening} {...shared} />;
    case 'split':
      return <SplitBillModal key={opening} {...shared} />;
    case 'merge':
      return <MergeTablesModal key={opening} {...shared} />;
    case 'bill':
      return <BillPreview key={opening} {...shared} />;
    case 'voidLine':
      return lineId ? <VoidLineModal key={opening} {...shared} lineId={lineId} /> : null;
  }
}
