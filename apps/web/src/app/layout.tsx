import type { ReactNode } from "react";

/** The real <html> is rendered by app/[locale]/layout.tsx (it needs the language and direction). */
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
