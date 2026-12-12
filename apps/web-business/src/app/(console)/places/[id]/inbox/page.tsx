import { redirect } from "next/navigation";
import { flagOn } from "@/lib/identity";
import { placeHomeHref } from "@/lib/routes";

// Inbox is gone (MESITA-6781, Pato's canvas 2026-12-11): its address opens the
// place's first page, for old links and bookmarks.
export default async function InboxPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(placeHomeHref(id, await flagOn("bids")));
}
