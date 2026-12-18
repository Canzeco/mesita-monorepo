import { PageSkeleton } from "@/components/admin-ui";

// While the page reads its requests (MESITA-5696): the band and card bones, so
// the previous page does not stay painted after the rail tap.
export default function CreditLinesLoading() {
  return <PageSkeleton variant="cards" />;
}
