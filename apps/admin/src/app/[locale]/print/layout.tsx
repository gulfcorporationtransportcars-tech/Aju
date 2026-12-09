import type { ReactNode } from "react";

/** Printable documents: white page, no menus. Ctrl+P prints exactly this. */
export default function PrintLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-white print:bg-white">{children}</div>;
}
