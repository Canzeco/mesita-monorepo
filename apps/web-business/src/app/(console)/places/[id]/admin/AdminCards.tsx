"use client";

import { AdminSection, type AdminCardsView } from "@/components/place-manage/sections/AdminSection";
import { usePlaceContext } from "@/components/place-manage/PlaceContext";

// The place's internal facts, the page that was web-admin's Single Place ›
// Admin (MESITA-3104): one sub-page's cards. It reads the live place so a
// write here shows at once.
export function AdminCards({ view, bidsLive }: { view: AdminCardsView; bidsLive: boolean }) {
  const { place } = usePlaceContext();
  return <AdminSection place={place} view={view} bidsLive={bidsLive} />;
}
