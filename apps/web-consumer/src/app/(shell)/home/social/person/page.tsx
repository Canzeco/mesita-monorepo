"use client";

import { Suspense } from "react";

import { PersonSafety } from "@/components/consumer/home/PersonSafety";
import { PersonProfile } from "@/components/consumer/home/SocialFeed";

// A member's card (MESITA-4113). The query is the event — person, kind, at —
// because the feed names the member and never stores an id (MESITA-2460).
// Block and Report sit under the card (MESITA-5990), as on the phone.
export default function PersonProfilePage() {
  return (
    <Suspense>
      <div className="flex min-h-0 flex-1 flex-col">
        <PersonProfile />
        <PersonSafety />
      </div>
    </Suspense>
  );
}
