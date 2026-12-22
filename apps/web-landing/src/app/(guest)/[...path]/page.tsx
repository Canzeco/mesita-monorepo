import { titledMetadata } from "@/lib/request-language";
import { notFound, redirect } from "next/navigation";
import { AppHandoff } from "@/components/guest/AppHandoff";
import { guestAppLink } from "@/lib/app-return";
import { isHiddenLink } from "@/lib/hidden-links";
import { siteCapabilities } from "@/lib/site-capabilities";

// EVERY OTHER OLD GUEST ADDRESS, WITH GUEST_WEB ON (MESITA-6439). Off, the
// proxy (src/proxy.ts) answers each guest root with the "Open Mesita" page
// before this route, and the (guest) layout 404s anything else. On:
//
//   /wallet/gift/<t>   307 to /g/<t>, the gift's own page (the old web's
//                      gift address)
//   /sign              307 to /consumer-app: Sign in is the download page (MESITA-6435)
//   any other guest root (pay, wallet, me, reserve, reservation,
//   reservations, saved, …)
//                      the For Consumers page in the frame, with the same path in the
//                      app (mesita://…) for a phone that has it
//                      A link that starts something of a product that is
//                      off is a 404 (lib/hidden-links.ts, MESITA-7724)
//   anything else      this site's 404
//
// A page, not a route handler, so it can draw the frame (decision logged on
// MESITA-6439). no-store comes with force-dynamic; no-referrer from
// next.config.ts.
export const dynamic = "force-dynamic";

// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("getApp", {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
});

type Props = {
  params: Promise<{ path: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function toQuery(search: Record<string, string | string[] | undefined>): URLSearchParams {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  }
  return query;
}

export default async function GuestLinkPage({ params, searchParams }: Props) {
  const segments = (await params).path;
  const root = segments[0] ?? "";
  if (root === "wallet" && segments[1] === "gift" && segments[2] && segments.length === 3) {
    redirect(`/g/${encodeURIComponent(segments[2])}`);
  }
  if (root === "sign") redirect("/consumer-app");
  const pathname = `/${segments.map(encodeURIComponent).join("/")}`;
  const query = toQuery(await searchParams);
  const link = guestAppLink(pathname, query, { guestWeb: true });
  if (!link) notFound();
  // MESITA-7724: a product that is off starts nothing.
  if (isHiddenLink(pathname, query, await siteCapabilities())) notFound();
  return <AppHandoff link={link} />;
}
