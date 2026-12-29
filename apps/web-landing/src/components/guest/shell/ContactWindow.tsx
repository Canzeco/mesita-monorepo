"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { InvestorContactDialog } from "../investors/InvestorContactDialog";
import { useLitTab } from "../use-lit-tab";
import { CONTACT_EVENT, openContact } from "./contact";
import { ContactDialog } from "./ContactDialog";

const ANCHOR = "#contact";

/** The shell's one Contact window (contact.ts). An old /investors#contact
 *  link, once the form's own band, opens it too. */
export function ContactWindow() {
  const investors = useLitTab() === "investors";
  // The address it was opened on, so leaving that page closes it.
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  if (openAt !== null && openAt !== pathname) setOpenAt(null);
  const open = openAt === pathname;
  useEffect(() => {
    const show = () => setOpenAt(pathname);
    window.addEventListener(CONTACT_EVENT, show);
    return () => window.removeEventListener(CONTACT_EVENT, show);
  }, [pathname]);
  useEffect(() => {
    if (!investors) return;
    const follow = () => {
      if (window.location.hash === ANCHOR) openContact();
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [investors]);
  const close = () => {
    setOpenAt(null);
    // Off the address, so the same link opens it again.
    if (window.location.hash === ANCHOR)
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
  };
  return investors ? (
    <InvestorContactDialog open={open} onClose={close} />
  ) : (
    <ContactDialog open={open} onClose={close} />
  );
}
