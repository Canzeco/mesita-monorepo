"use client";

import { useConsumerProfile } from "@/lib/use-consumer-profile";
import { DestTile, type TileState } from "./profile-sections";
import { MeHubFrame } from "./hub-tiles";
import { IdentityBar } from "./IdentityBar";
import { href } from "@/lib/routes/href";
import { useUnseenNotificationCount } from "@/components/consumer/use-unseen-notifications";
import {
  useReservations,
  useVisits,
} from "@/components/consumer/activity/MeLists";
import { isOpenVisit, isTicketVisit } from "@/lib/ticket-rows";
import { welcomeMissing } from "@/lib/welcome-list";
import { usePartnerStanding } from "@/lib/use-partner-standing";
import { useT } from "@/i18n/useT";

// The Me surface — the identity header, then ten cells in Pato's order
// (MESITA-3855; Welcome, MESITA-5748):
//
//   header         name and Class; no Instagram (MESITA-4863)
//   Welcome        first while an item is open, else last before Settings
//   2              Profile · Class
//   2              Notifications · Reservations
//   2              Tickets · Share (MESITA-3885; Share for Gift, MESITA-3940)
//   1              Settings
//
// THE CELLS LIVE IN hub-tiles.tsx, rows and words, with the scroller they sit
// in: (hub)/loading.tsx draws the same rows while this page loads (Pato,
// MESITA-2701: "the placeholders must be similar to the page you are
// loading, like the sizes"). TEN CELLS, AND THAT IS THE WHOLE PAGE.
// route-structure T8 pins them.
//
// EVERY CELL IS A ROUTE (Pato, MESITA-1789), or Soon and opens nothing
// (Plan, MESITA-3855). Sheets over this hub stacked history as overlays.
// DestTiles Link to /me/<box>.
//
// THERE IS NO PASSPORT (Pato, MESITA-2043: "we don't have passports");
// /me/passport 308s to /me/profile. Its member number moved to Profile, then
// left the guest app (MESITA-3874).
//
// NO TILE PRINTS A GUEST FACT (Pato, MESITA-2607: "in the boxes below don't
// display anything of info of the user ... don't display info
// preliminarily"). The header card holds the four facts; every tile's
// subtitle is a static description of what its page holds. Until MESITA-2607
// Profile printed the member number, Instagram the handle, Class and Plan the
// guest's values, each behind a loading skeleton.
//
// BUT THE BOXES SHOW THEIR STATE (MESITA-3885, Pato: "mention in the boxes the
// states too ... the number of reservations or red bubbles"). Not facts, and
// never a skeleton: one bubble with a number on the box's right edge, the
// same size on every box (MESITA-3996: "ALL BUBBLES MUST BE THE SAME SIZE"),
// fading in when its read lands. Red where something waits for the guest:
//   Notifications  red count of unseen
//   Reservations   red count of those whose place offered other times and
//                  wait for the guest's pick; else ink count of upcoming
//   Tickets        red count of open bills
//   Profile        red 1 while Last name is empty (reservations need it)
// Until MESITA-3996 Tickets, Profile and a pick waiting wore a 10px dot.
// The reads are the ones Me's own pages make, by the same keys, so a box and
// its page share one read.
//
// WELCOME SAYS A FACT (Genesis C2, MESITA-5748), the one box that does: red
// count of its three items still to do (phone verified, Instagram, photo),
// or an ink check once all are done, when it also leaves the first place
// for the last before Settings. Read from the profile row the page holds.

export function ProfileClient() {
  // The row the shell already read (MESITA-3014): Me paints the guest's name
  // and photo on its first frame, and revalidates in the background.
  const { data: profile, loading } = useConsumerProfile();
  const t = useT();
  const unseen = useUnseenNotificationCount();
  const reservations = useReservations();
  const visits = useVisits();
  // PARTNERS (MESITA-5790): its row shows only once the server answers that
  // genesis_partners is on; off, loading or a failed read keeps Me as it was.
  const partnersOn = usePartnerStanding().kind === "on";

  // THE BOXES' STATES (MESITA-3885). A read not landed yet, or failed,
  // leaves its box plain.
  const upcoming = reservations.rows?.filter((r) => r.upcoming).length ?? 0;
  const mustPick = (reservations.data?.rows ?? []).filter(
    (r) =>
      r.state === "pending" &&
      Array.isArray(r.alternatives) &&
      r.alternatives.length > 0 &&
      Date.parse(r.reserved_at) >= reservations.nowMs,
  ).length;
  // Only a bill Tickets shows (MESITA-3997): the guest's own lives on Pay.
  const billsOpen = (visits.data?.visits ?? []).filter((v) => isOpenVisit(v) && isTicketVisit(v)).length;
  const noLastName = !!profile && !profile.last_name?.trim();
  // Until the profile lands the box is plain and first (the fallback's order).
  const welcomeLeft = profile ? welcomeMissing(profile) : null;
  const states: Record<string, TileState> = {
    ...(welcomeLeft == null
      ? {}
      : {
          [href("meWelcome")]: welcomeLeft
            ? {
                count: welcomeLeft,
                countTone: "red",
                label: t("welcome.left", { count: welcomeLeft }),
              }
            : { done: true, label: t("welcome.complete") },
        }),
    [href("meNotifications")]: {
      count: unseen,
      countTone: "red",
      label: unseen ? t("me.hub.state.new", { count: unseen }) : undefined,
    },
    // One bubble per box: a pick waiting outranks the plain count.
    [href("reservationsUpcoming")]: mustPick
      ? {
          count: mustPick,
          countTone: "red",
          label: t("me.hub.state.pick", { count: mustPick }),
        }
      : {
          count: upcoming,
          countTone: "ink",
          label: upcoming ? t("me.hub.state.upcoming", { count: upcoming }) : undefined,
        },
    [href("meTicketsVisits")]: {
      count: billsOpen,
      countTone: "red",
      label: billsOpen ? t("me.hub.state.open", { count: billsOpen }) : undefined,
    },
    [href("meProfile")]: {
      count: noLastName ? 1 : 0,
      countTone: "red",
      label: noLastName ? t("me.hub.state.lastName") : undefined,
    },
  };

  return (
    <MeHubFrame
      welcomeDone={welcomeLeft === 0}
      partners={partnersOn}
      bar={
        <IdentityBar
          profile={profile}
          loading={loading}
        />
      }
      tile={(cell, shape) => (
        <DestTile
          shape={shape}
          Icon={cell.Icon}
          title={cell.title}
          summary={cell.summary}
          href={cell.href}
          soon={cell.soon}
          state={states[cell.href]}
        />
      )}
    />
  );
}
