import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { moneyLabel } from "@/generated/shared/lib/money";
import { features } from "@/lib/app-features";
import { plain } from "@/lib/storage";
import { supabase } from "@/lib/supabase";
import { useT } from "@/lib/i18n/useT";

import { readGiftPreview, readPayPlaceName } from "./api";
import { useSession } from "./store";
import { peekTarget } from "./target";

// THE SIGN-IN HEADLINE FOLLOWS THE LINK (MESITA-3526
// and MESITA-4229; native since MESITA-6289). A guest who came from a
// table's Pay QR reads "Pay at <place>"; from a friend's gift link, "Credit
// from a friend" and what it holds. Any failed or slow read keeps the plain
// headline: sign-in never waits on it.

/** What the link kept for after sign-in asks about. Pure. */
function signLinkOf(path: string | null): { kind: "gift"; token: string } | { kind: "pay" | "card"; placeId: string } | null {
  if (!path) return null;
  const gift = /^\/pay\/gift\/([^/?#]+)/.exec(path);
  if (gift) {
    try {
      return { kind: "gift", token: decodeURIComponent(gift[1]) };
    } catch {
      return null;
    }
  }
  // Mesita Wallet: a place's own link, Add this card (MESITA-8063).
  const card = /^\/place\/([^/?#]+)\/add$/.exec(path.split("?")[0]);
  if (card) return { kind: "card", placeId: card[1] };
  if (/^\/pay\/code(\?|$)/.test(path)) {
    const placeId = new URLSearchParams(path.split("?")[1] ?? "").get("placeId");
    if (placeId) return { kind: "pay", placeId };
  }
  return null;
}

/** A place's name before the guest holds its card (Mesita Wallet's Add this card). */
export function usePlaceName(placeId: string): string | null {
  const read = useQuery({ queryKey: ["sign-pay-place", placeId], queryFn: ({ signal }) => readPayPlaceName(placeId, signal), enabled: placeId !== "", retry: false, staleTime: Infinity });
  return read.data ?? null;
}

/** The headline and the line under it, in the guest's language, or null
 *  for the plain ones. */
export function useSignHeadline(): { headline: string; line: string } | null {
  const t = useT();
  const [link] = useState(() => signLinkOf(peekTarget()));
  const pay = useQuery({
    queryKey: ["sign-pay-place", link && link.kind !== "gift" ? link.placeId : null],
    queryFn: ({ signal }) => (link && link.kind !== "gift" ? readPayPlaceName(link.placeId, signal) : null),
    enabled: !!link && link.kind !== "gift",
    retry: false,
    staleTime: Infinity,
  });
  const gift = useQuery({
    queryKey: ["sign-gift", link?.kind === "gift" ? link.token : null],
    queryFn: ({ signal }) => (link?.kind === "gift" ? readGiftPreview(link.token, signal) : null),
    enabled: link?.kind === "gift",
    retry: false,
    staleTime: Infinity,
  });
  if (pay.data && link?.kind === "card") return { headline: t("signIn.wallet.cardHeadline", { place: pay.data }), line: t("signIn.wallet.line") };
  if (pay.data) return { headline: t("signIn.payHeadline", { place: pay.data }), line: t("signIn.payTitle", { place: pay.data }) };
  if (gift.data) {
    const g = gift.data;
    const amount = moneyLabel(g.amountCents, g.currency);
    const key = `signIn.gift.${g.claimed ? "claimed" : "open"}${g.placeName ? "" : "NoPlace"}`;
    return { headline: t("signIn.gift.headline"), line: t(key, { amount, place: g.placeName ?? "" }) };
  }
  // Mesita Wallet opens on the guest's cards: so says its sign-in.
  if (!features.discovery) return { headline: t("signIn.wallet.headline"), line: t("signIn.wallet.line") };
  return null;
}

/** What the provider told Auth about the signed-in guest (Google's names),
 *  read from the session on this phone with no network; null without one. */
export function useAuthMetadata(): Record<string, unknown> | null {
  const { guestId } = useSession();
  const q = useQuery({
    queryKey: ["auth-metadata", guestId],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return (data.session?.user.user_metadata as Record<string, unknown> | undefined) ?? null;
    },
    enabled: guestId !== null,
    staleTime: Infinity,
  });
  return q.data ?? null;
}

// "LAST USED" (the web's MESITA-5334/6048): phone, Google and Apple each make
// their own account, so the way this install last signed in with wears a
// small tag. Written only once a sign-in really became a session.

export type SignWay = "phone" | "google" | "apple";

const LAST_WAY_KEY = "mesita.lastSignIn";
const LAST_WAY_QUERY = ["last-sign-way"] as const;

function isSignWay(v: unknown): v is SignWay {
  return v === "phone" || v === "google" || v === "apple";
}

export async function rememberSignWay(way: SignWay): Promise<void> {
  await plain.set(LAST_WAY_KEY, way).catch(() => undefined);
}

export function useLastSignWay(): SignWay | null {
  const q = useQuery({
    queryKey: LAST_WAY_QUERY,
    queryFn: async () => {
      const v = await plain.get(LAST_WAY_KEY).catch(() => null);
      return isSignWay(v) ? v : null;
    },
    staleTime: 0,
  });
  return q.data ?? null;
}
