import { requireTab } from "@/lib/identity";

// The editor is mounted by PlaceScroll on every view, so a tab change never
// drops a draft; its last card is Google Reviews (MESITA-3403, one column like
// the rest). The place layout already 404s a place the caller may not open.
// This page reads nothing (MESITA-5466): a read here would re-run
// business-place-get on every click from a sibling page (a click is a new
// request, where the layout's request cache does not reach) only to repeat
// that 404, ~1 s for nothing.
export default async function ProfilePage() {
  await requireTab("profile"); // no capability, so no read
  return null;
}
