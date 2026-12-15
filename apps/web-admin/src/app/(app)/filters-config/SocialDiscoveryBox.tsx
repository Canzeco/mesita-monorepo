"use client";

import { Users } from "lucide-react";
import { NumberField, SectionCard } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  SOCIAL_LATEST_EVENTS_MAX,
  SOCIAL_LATEST_EVENTS_MIN,
  SOCIAL_LIKES_BOUNDS,
  SOCIAL_LIKES_LABELS,
  type SocialLikesKey,
  SOCIAL_FEED_BOUNDS,
  SOCIAL_FEED_KEYS,
  SOCIAL_FEED_LABELS,
  type SocialConfig,
  type SocialFeedKey,
  type DiscoveryConfig,
} from "./catalog";
import { Formula } from "./Formula";
import {
  BOX_SLICES,
  fmtProx,
  Group,
  Meta,
  proximityAt,
  same,
  Save,
  unsaved,
  useDiscoveryEditor,
} from "./PipelineBoxes";

// Social ───────────────────────────────────────────────────────────────
// Home › Social's length (MESITA-4572) and how a place's likers are ranked
// for the Home preview (MESITA-5588; edited here, MESITA-5693, Pato:
// the box states how likes are ranked and lets him change the parameters).
// One Save sends `social` whole; the server merges it and refuses a likes
// parameter outside its bounds.
const LIKES_HINTS: Record<SocialLikesKey, string> = {
  halfLifeHours: "H: a like this many hours old counts half as much as a new one.",
  followerCap: "F max: followers above this count no further. Applied in the backend only, never shown to guests.",
  unknownFollowers: "The follower count used for a liker whose followers were never read.",
};
const LIKES_FIELDS = ["halfLifeHours", "followerCap", "unknownFollowers"] as const satisfies readonly SocialLikesKey[];

// Feed ranking (MESITA-6938, Pato: "half distance de 10 y distance exponent
// de 3 sin límite de radio"). Its numbers live in `social` beside the likes
// ranking, so this card saves them: the Lanes card saves only the lanes'
// recipes.
const FEED_HINTS: Record<SocialFeedKey, string> = {
  feedHalfKm: "Proximity is ½ this far from the guest's point. No radius: farther events only sink.",
  feedDistanceExp: "How fast Proximity falls past the half distance; 0 leaves distance out.",
  feedHalfLifeHours: "An event this many hours old counts half as much as a new one.",
};

/** What the feed's numbers do, from the card as edited. */
function socialFeedEffect(social: SocialConfig): string {
  const h = social.feedHalfKm;
  const far = 3 * h;
  const day = Math.pow(0.5, 24 / social.feedHalfLifeHours);
  return `½ at ${h} km · ${Number(far.toFixed(2))} km ×${fmtProx(proximityAt(far, h, social.feedDistanceExp))} · a day old ×${fmtProx(day)}`;
}

export function SocialDiscoveryBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.social);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const dirty = !same(cfg.social, saved.social);
  const set = (patch: Partial<DiscoveryConfig["social"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, social: { ...c.social, ...patch } }));
  };
  return (
    <SectionCard
      id="s-social"
      icon={<Users />}
      title="Social"
      subtitle="Home › Social's length and order, and how a place's likes are ranked for the Home preview."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <NumberField
          label="Latest events shown"
          value={cfg.social.latestEvents}
          min={SOCIAL_LATEST_EVENTS_MIN}
          max={SOCIAL_LATEST_EVENTS_MAX}
          disabled={off}
          hint="How many of the newest events the Social feed shows, then it ends."
          onChange={(latestEvents) => set({ latestEvents })}
        />
      </div>
      <div className="mt-6">
        <Group title="Feed ranking">
          <Meta>
            The feed holds the newest events (Latest events shown) and orders them. A point: no radius,
            Score = Recency × Proximity. A city: the city&apos;s circle, newest first. No location: newest first.
          </Meta>
          <Formula>
            Social: Score = (1/2)^(age hours / half-life) × 1 ÷ (1 + (distance ÷ half distance)^exponent)
          </Formula>
          <div className="grid gap-3 sm:grid-cols-3">
            {SOCIAL_FEED_KEYS.map((k) => (
              <NumberField
                key={k}
                label={SOCIAL_FEED_LABELS[k]}
                value={cfg.social[k]}
                min={SOCIAL_FEED_BOUNDS[k].min}
                max={SOCIAL_FEED_BOUNDS[k].max}
                decimals={SOCIAL_FEED_BOUNDS[k].decimals > 0}
                disabled={off}
                hint={FEED_HINTS[k]}
                onChange={(v) => set({ [k]: v })}
              />
            ))}
          </div>
          <Meta>Effect: {socialFeedEffect(cfg.social)}</Meta>
        </Group>
      </div>
      <div className="mt-6">
        <Group title="Likes ranking">
          <Meta>
            The Home preview names a place&apos;s top three likes. A newer like ranks higher, and so does a
            like from someone with more followers, up to the cap:
          </Meta>
          <Formula>
            score = (1/2)^(age hours / H) × log10(1 + min(followers, F max))
          </Formula>
          <div className="grid gap-3 sm:grid-cols-2">
            {LIKES_FIELDS.map((k) => (
              <NumberField
                key={k}
                label={SOCIAL_LIKES_LABELS[k]}
                value={cfg.social[k]}
                min={SOCIAL_LIKES_BOUNDS[k].min}
                max={SOCIAL_LIKES_BOUNDS[k].max}
                disabled={off}
                hint={LIKES_HINTS[k]}
                onChange={(v) => set({ [k]: v })}
              />
            ))}
          </div>
        </Group>
      </div>
      <Save editor={editor} dirty={dirty} />
    </SectionCard>
  );
}
