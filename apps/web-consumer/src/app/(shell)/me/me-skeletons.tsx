import type { ReactNode } from "react";
import { Skeleton, SkeletonLine } from "@/components/shared";
import {
  IDENTITY_RING_CLASS,
} from "@/components/consumer/identity-card-layout";
import { ICON_CHIP_CLASS } from "@/components/consumer/me/settings-rows";

// ─── Me's loading silhouettes (MESITA-2701) ─────────────────────────────────
//
// Pato, MESITA-2701: "the placeholders must be similar to the page you are
// loading, like the sizes". Each block here is the box of the real element
// it stands in for, in the same order, so nothing jumps when the data lands.
//
// THE FRAME IS REAL, THE DATA IS NOT. Bands, card frames, eyebrows, titles,
// captions and the back button are drawn as themselves; what the page is
// still waiting for — the guest's photo and facts — and every door (a row
// that links, a switch) is a muted block at that element's size, inert.
// Text bars sit on the real line's own line-height (SkeletonLine), never a
// guessed px. Long fixed words a bar cannot know the wrap of (Plan's perks,
// Instagram's pitch) are drawn as themselves too, so they wrap where the
// page's do.
//
// NOT A CLIENT MODULE: the route loading.tsx files are server components
// and import these directly; IdentityBar imports them on the client.

/** Me's header (IdentityBar) is a card since MESITA-4313 (Pato picked A of
 *  three mocks: "the header looks like shit"): the tiles' own material
 *  (profile-sections.tsx TILE_MATERIAL), the first card of the page, where a
 *  full-width white band with a hairline sat before. Shared so the card and
 *  its skeleton are one box. */
export const IDENTITY_BAR_CLASS =
  "border-border bg-card shadow-rest relative shrink-0 rounded-2xl border";
/** The card's body: 16px in on every side. */
export const IDENTITY_BAR_BODY_CLASS =
  "relative flex flex-col items-center p-4";

/** IdentityCard while the profile loads: the 72px photo in its ring, then
 *  the two 40px pills, name and Instagram (MESITA-4308, 4774, 5319). Every class is the card's own (identity-card-layout.ts),
 *  so nothing jumps when the profile lands (Pato, MESITA-2701: "the
 *  placeholders must be similar to the page you are loading, like the
 *  sizes"). */
export function IdentityCardSkeleton() {
  // The header (MESITA-4774): the 72px photo in its ring, then the 40px
  // pills: the name with its Class, and Instagram.
  return (
    <div aria-hidden className="flex w-full min-w-0 flex-col items-center gap-3">
      <div className={IDENTITY_RING_CLASS}>
        <Skeleton className="block h-[72px] w-[72px] rounded-full" />
      </div>
      {/* The two real pills, white with their hairline (MESITA-5319): the
          name with its Class, then Instagram (MESITA-5223), each with its
          words as a bone, so the second one never pushes the tiles down. */}
      <span className="flex w-full flex-col gap-2">
        {["w-28", "w-32"].map((w) => (
          <span key={w} className="border-border bg-card flex h-10 w-full items-center justify-center rounded-full border px-4">
            <Skeleton className={`h-3.5 ${w} rounded-full`} />
          </span>
        ))}
      </span>
    </div>
  );
}

/** The whole app bar, for /me's loading.tsx. */
export function IdentityBarSkeleton() {
  return (
    <div className={IDENTITY_BAR_CLASS}>
      <div className={IDENTITY_BAR_BODY_CLASS}>
        <IdentityCardSkeleton />
      </div>
    </div>
  );
}

/** One settings row (settings-rows.tsx: SettingsInfoRow, SettingsLinkRow,
 *  Contact's links, Instagram's photo and handle switches): px-4 py-3, the
 *  36px icon chip, a 14px label over an 11px line, and the 40×24 switch
 *  when the row has one.
 *
 *  A SWITCH ROW'S WORDS ARE ITS OWN (MESITA-2701). The photo switch paints
 *  its default line before its read lands, and that line wraps — two lines
 *  at every width — so pass `label` and `sub` and they are
 *  drawn as themselves, wrapping where the row's do. Without them the row is
 *  two bars, for a row whose one-line words are a door or data. */
export function SettingsRowSkeleton({
  label,
  sub,
  toggle = false,
}: {
  label?: string;
  /** Its words, or a catalog sentence (MeWords) on a server fallback. */
  sub?: ReactNode;
  toggle?: boolean;
}) {
  return (
    <div aria-hidden className="flex w-full items-center gap-3 px-4 py-3">
      <Skeleton className={ICON_CHIP_CLASS} />
      <span className="min-w-0 flex-1">
        {label ? (
          <span className="block text-sm font-semibold">{label}</span>
        ) : (
          <SkeletonLine className="text-sm" bar="w-24" />
        )}
        {sub ? (
          <span className="text-muted-foreground type-label block">{sub}</span>
        ) : (
          <SkeletonLine className="type-label" bar="w-2/3" />
        )}
      </span>
      {toggle && <Skeleton className="h-6 w-10 shrink-0 rounded-full" />}
    </div>
  );
}
