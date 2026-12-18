import { ConfigPageLayout } from "@/components/admin-ui";
import { PipelineNav } from "./PipelineNav";

// Places › Multiple Places — one flat page: Google Search · Mesita Search ·
// Create · Edit · Delete, over a list of Google Place IDs (MESITA-3942). Edit
// holds Enrich, Update and the visibility writes. The one-place sibling is
// Single Place (/manage-single), which runs the same actions on one place.
//
// No umbrella word over the writes (MESITA-2096): each verb is its own box,
// and the header names them.

export default function ManageMultipleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ConfigPageLayout
        title="Multiple Places"
        description="Many places at once. Google Search and Mesita Search look them up; Create, Edit and Delete write them. The rail jumps to each; one place at a time is Single Place."
        subnav={<PipelineNav />}
    >
      {/* pb tops the page's own pb-10/sm:pb-14 up to 64/96px. */}
      <div className="pb-6 sm:pb-10">{children}</div>
    </ConfigPageLayout>
  );
}
