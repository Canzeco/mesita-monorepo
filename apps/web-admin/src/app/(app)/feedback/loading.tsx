import { PageSkeleton } from "@/components/admin-ui";

// Feedback while it loads (MESITA-5738): the band, then one card of row
// bones, the shape of the one list that lands.
export default function FeedbackLoading() {
  return <PageSkeleton variant="table" />;
}
