"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { PlaceFlash } from "./Dialog";
import { usePlaceCopy } from "./copy";

// WHY HOME, NOT THE PLACE (MESITA-4917; on the web since MESITA-6437). A
// place route sends a place that is gone (consumer-place-get answered 404)
// to Home with `?gone=<id>`; mounted on Home, this says so once, then takes
// `gone` off the address so a reload does not say it again.
export function PlaceGoneNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const goneText = usePlaceCopy()("gone");
  const gone = params.get("gone");
  const [shown, setShown] = useState<string | null>(null);

  // Say it (in a callback, not the effect's body: Next 16 lint) and take
  // `gone` off the address.
  useEffect(() => {
    if (!gone) return;
    setTimeout(() => setShown(goneText), 0);
    const next = new URLSearchParams(params.toString());
    next.delete("gone");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [gone, goneText, params, pathname, router]);

  // Three seconds on screen.
  useEffect(() => {
    if (!shown) return;
    const hide = setTimeout(() => setShown(null), 3_000);
    return () => clearTimeout(hide);
  }, [shown]);

  return <PlaceFlash text={shown} />;
}
