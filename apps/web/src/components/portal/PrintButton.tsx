"use client";

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="no-print rounded-sm border border-line px-3 py-1.5 text-sm hover:border-gold-deep">
      {label}
    </button>
  );
}
