"use client";

import { SocialFeed } from "./SocialFeed";

// HOME › SOCIAL'S SCREEN (MESITA-6440): the feed in the guest frame's centre,
// which wears `.guest-web` (the phone's greys).
export function SocialHome() {
  return (
    <div className="guest-web bg-card flex min-h-full flex-1 flex-col" data-home-social>
      <SocialFeed />
    </div>
  );
}
