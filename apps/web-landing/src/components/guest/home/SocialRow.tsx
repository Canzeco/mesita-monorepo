// THE SOCIAL ROW'S PIECES ON THE WEB (MESITA-6440): who leads the line,
// their face and how long ago, for a place's Social tab
// (SocialPlaceList.tsx) and the Guide's (search/SocialFeed.tsx). The phone
// (apps/mobile features/social/screens/feed-screen.tsx) wins on look and
// words.
//
// WHAT A VISITOR SEES IS WHAT THE SERVER SENDS AN ANONYMOUS CALLER
// (consumer-activity-list): every person is "Guest", their age on their
// sex's colour (a grey disc with no age), never a photo or a handle, and
// every time cut to its day. A Private member's like is "A private user"
// (MESITA-8173). The web adds nothing and reconstructs nobody.
//
// THE TIME IS THE PHONE'S CLOCK ("14h", "3d"): the server cuts an anonymous
// event's time to 00:00Z of its day, so the clock counts from there. It
// reveals nothing more than the day.

import type { ActivityPerson } from "@/lib/api/activity";

import { SocialFace } from "./SocialFace";

/** "now", "5m", "2h", "3d", "1w": the phone's ago() (apps/mobile
 *  lib/when.ts). */
export function shortAgo(iso: string, now = Date.now()): string {
  const mins = Math.floor(Math.max(0, now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(mins) || mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

/** Who leads the line: the name the server sends ("Guest"). */
export function feedWho(person: ActivityPerson): string {
  return person.name || "Guest";
}

/** The face: the person's age on their sex's colour, else a grey disc.
 *  Never an <img> of a person. */
export function Face({ person }: { person: ActivityPerson }) {
  return <SocialFace sex={person.sex} age={person.age} />;
}
