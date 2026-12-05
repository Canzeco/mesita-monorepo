import { PartnersSkeleton } from "@/components/consumer/me/PartnersPage";

// /me/partners's fallback: the page's own first frame.
export default function PartnersLoading() {
  return <PartnersSkeleton />;
}
