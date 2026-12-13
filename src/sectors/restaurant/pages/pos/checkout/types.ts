/**
 * Contract between the ordering screen and the checkout dialogs.
 *
 * The ordering screen (`PosPage`) opens every dialog of this folder through one handler
 * (`openDialog(kind, orderId, lineId?)` in `components/PosDialogs.tsx`) and keeps the dialog mounted on its own
 * `orderId`, so a dialog may finish its work after the order has left the cart (a paid order showing its receipt).
 * `onClose` only closes the dialog: the cart follows the store by itself (a paid, voided or merged order leaves it).
 */
export interface CheckoutDialogProps {
  /** Id of the order the dialog works on (`Order.id`). */
  orderId: string;
  open: boolean;
  onClose: () => void;
}

export interface VoidLineDialogProps extends CheckoutDialogProps {
  /** Id of the line to void (`OrderLine.id`) — a line already sent to the kitchen. */
  lineId: string;
}
