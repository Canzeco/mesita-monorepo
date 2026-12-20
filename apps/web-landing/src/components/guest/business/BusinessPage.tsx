"use client";

import { AppListing } from "@/components/guest/AppListing";

// /business, THE BUSINESS APP (MESITA-6889): the app listing a restaurant,
// café or bar reads, the chef-owner's photo and "Liquidity that comes with
// future customers.", Global Discovery and Prepaid Sales, iPhone · Android ·
// Web. It replaced the long page (how it works, solutions, modules, pricing),
// Pato 2026-12-14 picking one screen that never scrolls.
export function BusinessPage() {
  return <AppListing kind="business" />;
}
