import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SocialHome } from "@/components/guest/home/SocialHome";
import { guestWebOn } from "@/lib/guest-web";

// HOME › SOCIAL — /home/social (MESITA-6440): Home's third lens, what other
// people view and like around the visitor, as the server sends it to anyone
// without an account. Behind GUEST_WEB like every guest page: the group's
// layout already answers 404 when it is off, and the page says so too.

export const metadata: Metadata = {
  title: "Social",
  alternates: { canonical: "/home/social" },
  robots: { index: false },
};

export default function HomeSocialPage() {
  if (!guestWebOn()) notFound();
  return <SocialHome />;
}
