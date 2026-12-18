import { ConfigPageLayout } from "@/components/admin-ui";
import { REPICK_SLOT_ID, RepickFamilies } from "./RepickFamilies";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// Objects › Multiple Places: one list, one action bar (MESITA-7363). The
// list of places is Places (/manage-single). Re-pick families runs
// over every place, so it is the page's one action, in the band; its progress
// lands in the slot above the list.

export default function ManageMultipleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.multiple} title="Multiple Places" right={<RepickFamilies />}>
      <div id={REPICK_SLOT_ID} className="empty:hidden" />
      {children}
    </ConfigPageLayout>
  );
}
