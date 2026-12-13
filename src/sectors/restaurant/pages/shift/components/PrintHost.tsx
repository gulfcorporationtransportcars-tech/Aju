/** One 80mm print preview per screen: the page hands it a job (receipt, Z-report, slip, refund note) and it shows and prints it. */
import type { ReactNode } from 'react';
import { PrintPreview } from '@/core/print';

export interface PrintJob {
  /** Name of the preview dialog. */
  title: string;
  /** Suggested PDF file name. */
  fileName: string;
  /** A `ThermalReceipt` or `ThermalReport`. */
  doc: ReactNode;
}

export function PrintHost({ job, onClose }: { job: PrintJob | null; onClose: () => void }) {
  return (
    <PrintPreview open={job !== null} onClose={onClose} title={job?.title ?? ''} paper="receipt80" fileName={job?.fileName}>
      {job?.doc}
    </PrintPreview>
  );
}
