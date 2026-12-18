import Link from "next/link";
import { CurrencyDollarIcon } from "@phosphor-icons/react/dist/ssr";
import { FaqCard, Chip, ConfigPageLayout, Notice, SectionCard } from "@/components/admin-ui";
import { formatCountOf } from "@/lib/format";
import { CREDIT_LINES_PARENT } from "../credit-lines/nav";
import { listCommerces } from "./actions";
import { CommercesClient } from "./CommercesClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// Objects › Commerces (MESITA-7368, Pato, 2026-12-18: "one place has one
// commerce inside … commerces have lifecyles"). Every Commerce account, one
// row each: its place, its number, where it is in its life, and the place's
// Stripe account. Read-only: signing, lines, ending and opening another stay
// on Revisions › Activations.

export const dynamic = "force-dynamic";

export default async function CommercesPage() {
  const res = await listCommerces();
  const open = res.ok ? res.commerces.filter((c) => c.status === "open").length : 0;
  const places = res.ok ? new Set(res.commerces.map((c) => c.placeId)).size : 0;
  return (
    <ConfigPageLayout
      title="Commerces"
      description="Every Commerce account: what lets a place sell credit. A place has one open at a time and keeps the ended ones."
      right={res.ok && res.testMode ? <Chip tone="warning">Stripe test mode</Chip> : undefined}
    >
      {!res.ok ? (
        <Notice tone="error">Couldn&apos;t load the Commerce accounts: {res.error}. Reload the page to try again.</Notice>
      ) : (
        <SectionCard
          icon={<CurrencyDollarIcon aria-hidden />}
          title="Commerce accounts"
          subtitle={
            <>
              {formatCountOf(res.commerces.length, "account", "accounts")} · {open} open ·{" "}
              {formatCountOf(places, "place", "places")}. To approve a credit line, end an account or open another, go to{" "}
              <Link href={`${CREDIT_LINES_PARENT.href}?tab=all`} className="text-foreground underline underline-offset-2">
                Revisions › Activations
              </Link>
              .
            </>
          }
        >
          <CommercesClient commerces={res.commerces} />
        </SectionCard>
      )}
      <FaqCard folded items={PAGE_FAQS.commerces} />
    </ConfigPageLayout>
  );
}
