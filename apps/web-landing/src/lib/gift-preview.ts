import type { SupabaseClient } from "@supabase/supabase-js";

import { EFError, invokeEF } from "@/lib/api/_invoke";

// A FRIEND'S GIFT LINK ON THE WEB (MESITA-6439, imported from the old guest
// web's apiGetGiftPreview, lib/api/auth.ts at f89818baa^). One open read,
// consumer-gift-preview-get (verify_jwt false, open in the anonymous gate),
// run on the server only: the browser never sends the token to Supabase.
//
// Four answers, so the page can tell a missing link from a failed read:
//   open / claimed  the gift's amount, place and sender
//   taken_back      the sender took it back (MESITA-6455): the function
//                   answers the status alone, with no amount, place or sender
//   gone            the function's 404 `gone` (unknown, the other payments
//                   mode, the wrong-key cap) or its 400 for a key that is not
//                   a gift key: the web cannot tell these apart
//   error           anything else, a timeout included: try again
//   hidden          the function's `not_available` (MESITA-7700: Payments
//                   switched off on Admin console › Capabilities): the page
//                   answers not-found
//
// The token is a secret: nothing here logs it.

type GiftPreview = {
  amount_cents: number;
  currency: string;
  placeName: string | null;
  /** The place's first photo, for the card and the link card (MESITA-4363). */
  placePhoto: string | null;
  /** The sender's first name and photo (MESITA-4363); null when unknown. */
  senderName: string | null;
  senderPhoto: string | null;
};

export type GiftPreviewResult =
  | ({ kind: "open" } & GiftPreview)
  | ({ kind: "claimed" } & GiftPreview)
  | { kind: "taken_back" }
  | { kind: "gone" }
  | { kind: "hidden" }
  | { kind: "error" };

type PreviewAnswer = {
  gift: {
    status?: string;
    amount_cents?: number;
    currency?: string;
    place?: { name: string; photo?: string | null } | null;
    sender?: { firstName: string; photo: string | null } | null;
  };
};

/** Map the function's answer (or its refusal) to the page's four states.
 *  Exported for the test; an unknown status is an error, never an open gift. */
export function readGiftAnswer(answer: PreviewAnswer | EFError | unknown): GiftPreviewResult {
  if (answer instanceof EFError) {
    if (answer.code === "not_available") return { kind: "hidden" };
    if (answer.code === "gone" || answer.status === 404 || answer.status === 400) return { kind: "gone" };
    return { kind: "error" };
  }
  const gift = (answer as PreviewAnswer | null)?.gift;
  // Taken back carries nothing else: any amount sent with it is dropped.
  if (gift?.status === "taken_back") return { kind: "taken_back" };
  if (!gift || typeof gift.amount_cents !== "number" || typeof gift.currency !== "string") return { kind: "error" };
  if (gift.status !== "open" && gift.status !== "claimed") return { kind: "error" };
  return {
    kind: gift.status,
    amount_cents: gift.amount_cents,
    currency: gift.currency,
    placeName: gift.place?.name ?? null,
    placePhoto: gift.place?.photo ?? null,
    senderName: gift.sender?.firstName ?? null,
    senderPhoto: gift.sender?.photo ?? null,
  };
}

/** A gift link's preview, or `error` when no answer comes within
 *  `timeoutMs` (GIFT_PREVIEW_PAGE_TIMEOUT_MS on the page: a chat app keeps a
 *  link's first preview, MESITA-4391). */
export async function getGiftPreview(
  client: SupabaseClient,
  token: string,
  timeoutMs: number,
): Promise<GiftPreviewResult> {
  const read = invokeEF<PreviewAnswer>(client, "consumer-gift-preview-get", { token }).then(
    (res) => readGiftAnswer(res),
    (err: unknown) => readGiftAnswer(err instanceof EFError ? err : null),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<GiftPreviewResult>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "error" }), timeoutMs);
  });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}
