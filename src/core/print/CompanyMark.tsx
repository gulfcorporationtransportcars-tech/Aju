import clsx from 'clsx';

/**
 * The company mark (a Sur dhow under sail) as it appears on letterheads and
 * receipts. Colours come from the paper tokens in print.css; `mono` renders
 * it in pure black and white for thermal printers.
 */
export function CompanyMark({ mono = false, className }: { mono?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={clsx('doc-mark', mono && 'doc-mark--mono', className)}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="doc-mark__ground" width="64" height="64" rx="12" />
      <path className="doc-mark__hull" d="M14 44c6 6 30 6 36 0l4-10H10z" />
      <path className="doc-mark__sail" d="M32 12v22M32 14l14 18H32z" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}
