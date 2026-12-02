"use client";

// Premier, read-only (MESITA-5423: a place never buys a plan; Mesita never
// bills a place). One full-width card says each thing once:
//   · the level guests see now (Pro or Max, the Premier seal), or none;
//   · how often an ad slot showed the place and how often a guest opened it;
//   · the Upgrade days, running and queued, as rows of one table: the level,
//     from, until and where they came from (a guest, or Mesita).
// Guests upgrade a place from the Mesita app; nothing here buys, changes or
// stops anything. Pro and Max are the guest Upgrade's levels; guests see them
// marked Ad (package law).
//
// Every level, date and count is the server's (business-web-get-premier).

import { PremierRosette } from "@mesita/place-profile";
import type { PlacePremier } from "@/lib/business-api";
import { Card } from "@/components/shell/Page";
import { day } from "@/lib/format";
import { REFILL_ORIGIN } from "@/lib/premier-origin";

/** The level's name and the visibility it gives, in the guest Upgrade's
 *  words (MESITA-3910). Index = Premier level. */
const LEVEL_NAME = ["No Premier", "Pro", "Max"] as const;
const LEVEL_VISIBILITY = ["Organic visibility", "High visibility boost", "Max visibility boost"] as const;

const levelOf = (n: number) => (n === 1 || n === 2 ? n : 0);

// THE PREMIER TAG, as guests see it (Pato, 2026-11-29, MESITA-5173: "premier
// is yellow now, not red"): the consumer app's gold, a 1px black border and
// a black rosette (place-profile's profile-summary, MESITA-5095).
function Seal() {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[#141414] bg-[#E9C46A] px-2.5 text-sm font-medium text-neutral-950">
      <PremierRosette decorative className="h-4 w-4" fill="#141414" check="#fff" />
      Premier
    </span>
  );
}

export function PremierPanel({ data, loadError }: { data: PlacePremier | null; loadError: string | null }) {
  if (!data) {
    return (
      <Card>
        <p className="font-semibold">Premier didn&apos;t load.</p>
        <p className="text-muted-foreground mt-1 text-sm">{loadError}</p>
      </Card>
    );
  }

  const level = levelOf(data.level);
  const shown = data.ads.impressions;
  const opened = data.ads.taps;

  return (
    <div className="flex flex-col gap-3">
      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="px-5 py-5 sm:px-6">
          <p className="font-display flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {level > 0 ? `${LEVEL_NAME[level]} · ${LEVEL_VISIBILITY[level]}` : LEVEL_VISIBILITY[0]}
            {level > 0 ? <Seal /> : null}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            Guests can upgrade this place to Pro or Max from the Mesita app. Mesita never charges the place for it.
          </p>
          {level > 0 || shown > 0 || opened > 0 ? (
            <p className="text-muted-foreground mt-1 text-sm">
              Shown {shown.toLocaleString("en-US")} times · Opened {opened.toLocaleString("en-US")} times
            </p>
          ) : null}
        </div>

        {data.upgrades.length > 0 ? (
          <div className="border-border overflow-x-auto border-t">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-muted-foreground bg-muted/40 text-left">
                  <th scope="col" className="px-5 py-2.5 font-normal sm:px-6">Upgrade</th>
                  <th scope="col" className="px-3 py-2.5 font-normal">From</th>
                  <th scope="col" className="px-3 py-2.5 font-normal">Until</th>
                  <th scope="col" className="px-5 py-2.5 font-normal sm:px-6">From whom</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {data.upgrades.map((u) => (
                  <tr key={`${u.starts_at}-${u.ends_at}-${u.tier}`}>
                    <td className="px-5 py-3 font-semibold sm:px-6">{LEVEL_NAME[levelOf(u.tier)]}</td>
                    <td className="px-3 py-3 tabular-nums">{day(u.starts_at)}</td>
                    <td className="px-3 py-3 tabular-nums">{day(u.ends_at)}</td>
                    <td className="px-5 py-3 sm:px-6">{REFILL_ORIGIN[u.origin] ?? REFILL_ORIGIN.mesita}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-muted-foreground border-border border-t px-5 py-4 text-sm sm:px-6">
            No Upgrade now. An Upgrade is a level for a set time, bought by a guest or given by Mesita.
          </p>
        )}
      </Card>
    </div>
  );
}
