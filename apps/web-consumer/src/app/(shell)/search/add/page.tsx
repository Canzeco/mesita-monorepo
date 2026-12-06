"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { Screen } from "@/components/consumer/nav/Screen";
import { AddPlaceSheet } from "@/components/consumer/search/AddPlaceSheet";
import { useGenerateModal } from "@/components/consumer/search/GeneratePlaceDialog";
import { predictionOnMesita } from "@/components/consumer/search/search-pins";
import {
  apiGetPlaceCreatePricing,
  type PlaceCreatePricing,
} from "@/lib/api/place-create";
import { MONTERREY_CENTER } from "@/lib/map-defaults";
import { goBack } from "@/lib/navigate";
import { placeCreatePrice } from "@/lib/place-create";
import { placeHref } from "@/lib/place-route";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { toast } from "@/lib/toast";
import { useOpenPlaceHref } from "@/lib/use-open-place-href";
import { useT } from "@/i18n/useT";

// Add a place (MESITA-4113). The map's camera rides along as lat/lng so
// Google stays biased to where the guest was looking.
//
// A NEW PLACE COSTS A PRICE (MESITA-5180): the page reads the price once;
// while charging is on every Google-only row reads "Add · {price}" and its
// confirm asks to pay. A price that can't be read keeps today's Generate;
// a create that needs paying answers 402 and the confirm turns paid itself.
// With plans on, the same read carries the three products the confirm
// offers (MESITA-5745); the rows' price stays the place's own.
function AddPlaceBody() {
  const t = useT();
  const params = useSearchParams();
  const router = useRouter();
  const supabase = useBrowserSupabase();
  const open = useOpenPlaceHref();
  // Generate floats over this page (MESITA-4665).
  const { openGenerate, modal } = useGenerateModal();
  const [pricing, setPricing] = useState<PlaceCreatePricing | null>(null);
  useEffect(() => {
    let live = true;
    void apiGetPlaceCreatePricing(supabase).then((p) => {
      if (live) setPricing(p);
    });
    return () => {
      live = false;
    };
  }, [supabase]);
  const paidCents = pricing?.paid ? pricing.price_cents : null;
  // A missing or empty lat/lng is Monterrey, not 0,0: Number(null) and
  // Number("") are both 0, so read the raw params before converting.
  const rawLat = params.get("lat");
  const rawLng = params.get("lng");
  const lat = rawLat ? Number(rawLat) : NaN;
  const lng = rawLng ? Number(rawLng) : NaN;
  const origin =
    Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng }
      : MONTERREY_CENTER;

  return (
    <Screen title="Add a place" scrolls onBack={() => goBack(router)}>
      <AddPlaceSheet
        origin={origin}
        initialQuery={params.get("q") ?? ""}
        price={paidCents !== null ? placeCreatePrice(paidCents) : null}
        onPick={(row) => {
          if (predictionOnMesita(row)) {
            const id = row.mesitaSlug || row.mesitaId;
            if (id) open(placeHref(id));
            else {
              toast(t("search.notInSnapshot"));
            }
            return;
          }
          openGenerate({
            gid: row.placeId,
            name: row.mainText,
            address: row.secondaryText || null,
            priceCents: paidCents,
            // The read rides along: its three options and the no-refunds
            // line (MESITA-5745). Not landed yet, the card reads it itself.
            pricing: pricing ?? undefined,
          });
        }}
      />
      {modal}
    </Screen>
  );
}

export default function AddPlacePage() {
  return (
    <Suspense>
      <AddPlaceBody />
    </Suspense>
  );
}
