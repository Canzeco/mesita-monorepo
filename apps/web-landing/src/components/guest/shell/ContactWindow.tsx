"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { InvestorContactDialog } from "../investors/InvestorContactDialog";
import { CONTACT_EVENT, type ContactKind } from "./contact";
import { ContactDialog } from "./ContactDialog";

/** The shell's one Contact window (contact.ts). */
export function ContactWindow() {
  // The address it was opened on, so leaving that page closes it.
  const pathname = usePathname();
  const [at, setAt] = useState<{ path: string; kind: ContactKind } | null>(
    null,
  );
  if (at !== null && at.path !== pathname) setAt(null);
  useEffect(() => {
    const show = (event: Event) =>
      setAt({
        path: pathname,
        kind: (event as CustomEvent<ContactKind>).detail,
      });
    window.addEventListener(CONTACT_EVENT, show);
    return () => window.removeEventListener(CONTACT_EVENT, show);
  }, [pathname]);
  const kind = at?.path === pathname ? at.kind : null;
  const close = () => setAt(null);
  // Both stay mounted, so what was typed stays while they are closed.
  return (
    <>
      <InvestorContactDialog open={kind === "investor"} onClose={close} />
      <ContactDialog open={kind === "general"} onClose={close} />
    </>
  );
}
