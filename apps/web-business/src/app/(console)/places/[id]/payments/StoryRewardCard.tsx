"use client";

// STORY REWARD (MESITA-5960), built dark: the card shows only while the
// server sends `post_reward` (its flag on, the place in MXN). Off · MX$20 ·
// MX$50 · MX$100, one choice; it saves at once (business-payment-set, key
// `post_reward`). A refusal leaves the choice where it was and shows the
// server's sentence. Only who manages the place changes it; the server
// repeats the rule.

import { useState } from "react";
import { InstagramLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { useT } from "@/i18n/useT";
import { setStoryReward, type StoryReward } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { cn } from "@/lib/utils";
import { TEXT } from "./rows";

export function StoryRewardCard({
  placeId,
  initial,
  canEdit,
  onError,
}: {
  placeId: string;
  initial: StoryReward;
  canEdit: boolean;
  onError: (error: string | null) => void;
}) {
  const t = useT();
  const [reward, setReward] = useState(initial);
  const [saving, setSaving] = useState<number | "off" | null>(null);

  async function choose(cents: number | null) {
    if (cents === reward.cents) return;
    setSaving(cents ?? "off");
    onError(null);
    const r = await attempt(setStoryReward(placeId, cents));
    setSaving(null);
    if (!r.ok) return onError(r.error);
    setReward(r.data);
  }

  const choices: (number | null)[] = [null, ...reward.options];
  return (
    <div id="story-reward" className="scroll-mt-24">
      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 text-sm sm:px-6">
          <div className={cn("flex items-center gap-4", TEXT)}>
            <span className="bg-muted text-foreground grid size-10 shrink-0 place-items-center rounded-xl">
              <InstagramLogoIcon size={22} weight="bold" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="font-sans text-base font-semibold">Story Reward</h2>
              <p className="text-muted-foreground">{t("offers.storyLine")}</p>
            </div>
          </div>
          <div role="radiogroup" aria-label="Story Reward" className="flex w-full flex-wrap gap-2 pl-14 sm:w-auto sm:pl-0" data-story-reward>
            {choices.map((cents) => {
              const on = reward.cents === cents;
              const key = cents ?? "off";
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!canEdit || saving !== null}
                  onClick={() => void choose(cents)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-sm font-semibold tabular-nums disabled:opacity-60",
                    on ? "border-foreground bg-foreground text-background" : "border-border text-foreground",
                  )}
                >
                  {saving === key ? t("offers.saving") : cents === null ? t("offers.storyOff") : moneyLabel(cents, "MXN")}
                </button>
              );
            })}
          </div>
        </header>
        <footer className="border-border bg-muted/40 text-muted-foreground border-t px-5 py-3 text-xs sm:px-6">
          <p>{t("offers.storyFoot")}</p>
        </footer>
      </Card>
    </div>
  );
}
