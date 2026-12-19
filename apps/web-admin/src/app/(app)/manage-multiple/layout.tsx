import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// Objects › Multiple Places: one list, one action bar (MESITA-7363). The
// list of places is Places (/manage-single).

export default function ManageMultipleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.multiple} title="Multiple Places">
      {children}
    </ConfigPageLayout>
  );
}
