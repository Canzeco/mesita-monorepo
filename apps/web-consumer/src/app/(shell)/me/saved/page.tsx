import { SavedPage } from "@/components/consumer/me/SavedPage";

// /me/saved — the places the guest hearted, a page of its own (MESITA-5373,
// Pato: "when i click saved, saved must has its own page"). A redirect onto
// Home's Saved row before (MESITA-3723, MESITA-4327).
export const dynamic = "force-dynamic";

export default function Page() {
  return <SavedPage />;
}
