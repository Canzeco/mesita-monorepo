import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { titledMetadata } from "@/lib/request-language";
import { LIVE_STORES, storeForUserAgent } from "@/lib/app-stores";
import { ConsumersPage } from "@/components/guest/consumers/ConsumersPage";

// /consumer-app (MESITA-6431, MESITA-6435, MESITA-7297): For Consumers, the
// page Sign in opens and the QR points at. next.config.ts sends /app and
// /consumers here with a 308, query kept (an old QR, `?all`); /app/return
// (app/app/return/route.ts, the phone's way back from Stripe) stays apart.
//
// Once a store address is set (MESITA-6620, `lib/app-stores.ts`), a phone of
// that store's OS is sent straight to it, read from the request's user agent
// on the server so the QR lands in the store with no page in between. `?all`
// keeps the list on a phone (the full list of Mesita apps stays reachable).
// No store set: the page never reads the request and is today's page.

export { lightViewport as viewport } from "@/components/guest/chrome";

// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("getApp", {
  alternates: { canonical: "/consumer-app" },
});

type Props = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default function AppPage({ searchParams }: Props) {
  if (LIVE_STORES.length === 0) return <ConsumersPage />;
  return <StoreOrList searchParams={searchParams} />;
}

async function StoreOrList({ searchParams }: Props) {
  if ((await searchParams)?.all === undefined) {
    const store = storeForUserAgent((await headers()).get("user-agent"));
    if (store) redirect(store);
  }
  return <ConsumersPage />;
}
