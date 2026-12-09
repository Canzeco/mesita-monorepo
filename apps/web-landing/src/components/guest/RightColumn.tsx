"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { GetTheApp } from "./GetTheApp";
import { routeHref } from "./routes";

// THE DESKTOP'S RIGHT COLUMN (MESITA-6431, MESITA-6435): 380px, from lg up.
// It is the place column: a selected place opens here (J5, MESITA-6437).
// With nothing selected it shows Get the app. On /app it stays empty: the
// centre already is the download page, and the QR does not show twice.
export function RightColumn({ children }: { children?: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const empty = pathname === routeHref("app") && !children;
  return (
    <aside
      className="guest-web border-border bg-background sticky top-0 hidden h-dvh overflow-y-auto border-l p-4 lg:block scrollbar-thin-dark"
      data-guest-right
    >
      {empty ? null : (children ?? <GetTheApp />)}
    </aside>
  );
}
