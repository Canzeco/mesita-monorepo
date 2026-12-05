import { Skeleton } from "@/components/admin-ui";

// While Models loads (MESITA-5698). layout.tsx already paints the title band,
// so only the body's bones are drawn: the AI jobs card and the FAQs card.
export default function ModelsConfigLoading() {
  return <Skeleton count={2} label="Loading Models" />;
}
