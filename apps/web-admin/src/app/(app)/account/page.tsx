import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { FaqCard, Button, ConfigPageLayout, SectionCard } from "@/components/admin-ui";
import { authSignOut } from "@/app/auth/actions";
import { LogOut, UserRound } from "lucide-react";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/");

  return (
    <ConfigPageLayout
      title="Account"
      description="Signed-in operator for this admin console."
    >
      {/* One card: label over value on a phone, label beside
          value from sm, the long values wrap instead of pushing the page
          sideways, and Sign out sits apart under a hairline. */}
      <SectionCard icon={<UserRound />} title="Session">
        <dl className="divide-border mt-4 divide-y text-sm">
          <div className="flex flex-col gap-1 py-3 sm:grid sm:grid-cols-[8rem_1fr] sm:items-baseline sm:gap-4">
            <dt className="text-muted-foreground type-eyebrow">Email</dt>
            <dd className="min-w-0 font-medium break-words">{user.email ?? "(no email on file)"}</dd>
          </div>
        </dl>
        <form action={authSignOut} className="border-border mt-2 border-t pt-5">
          <Button
            type="submit"
            tone="secondary"
            icon={<LogOut className="h-4 w-4" />}
            className="w-full sm:w-auto"
          >
            Sign out
          </Button>
        </form>
      </SectionCard>
      <FaqCard folded items={PAGE_FAQS.account} />
    </ConfigPageLayout>
  );
}
