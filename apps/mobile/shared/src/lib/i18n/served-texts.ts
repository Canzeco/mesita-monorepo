import { AppState } from "react-native";
import { z } from "zod";

import { liveTexts, NO_TEXTS, placeTexts, type AppTexts } from "@/generated/shared/lib/app-texts";
import { callEdge } from "@/lib/edge";
import { plain } from "@/lib/storage";

import { thisApp } from "../other-app";

import i18n from "./config";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import { ownWords } from "./own-words";

// THE BACKEND'S TEXTS ON THE PHONE (MESITA-7423, docs/languages/backend-texts.md).
// The build's own catalogs are the first words and the fallback. The last
// answer of consumer-texts-get stays on the device and is shown at launch, with
// or without a connection; then the app asks whether there is a newer one, and
// again when it comes back to the front. A change is drawn at once. A call that
// fails changes nothing.

const phoneTexts = liveTexts({ en, "es-MX": esMX });

const KEY = "texts";
const ASK_AGAIN_MS = 5 * 60 * 1000;

const flat = z.record(z.string(), z.string());
const languages = z.object({ en: flat, "es-MX": flat });
const answerSchema = z.object({
  version: z.string(),
  /** Absent when the version held is the current one. */
  texts: z.object({ phone: languages, wallet: languages.optional(), place: languages }).optional(),
});
type Answer = z.infer<typeof answerSchema>;

let version: string | undefined;
let place: AppTexts = NO_TEXTS;

/** Mesita's served texts, with this app's own over the sentences it says its own way. */
function withOurs(texts: AppTexts, ours: AppTexts): AppTexts {
  const rest = (language: keyof AppTexts) => Object.fromEntries(Object.entries(texts[language]).filter(([key]) => !Object.hasOwn(ownWords[language], key)));
  return { en: { ...rest("en"), ...ours.en }, "es-MX": { ...rest("es-MX"), ...ours["es-MX"] } };
}

function show({ version: next, texts }: Answer): void {
  if (!texts) return;
  version = next;
  place = placeTexts.changed(texts.place);
  placeTexts.show(place);
  phoneTexts.show(phoneTexts.changed(withOurs(texts.phone, texts.wallet ?? NO_TEXTS)));
  // Every useT() and useLocale() reader draws again, as on a change of language.
  i18n.emit("languageChanged", i18n.language);
}

/** The place screen's changed texts, for usePlaceT. */
export const servedPlaceTexts = (): AppTexts => place;

async function restore(): Promise<void> {
  const kept = await plain.get(KEY);
  const answer = kept ? answerSchema.safeParse(JSON.parse(kept)) : null;
  if (answer?.success) show(answer.data);
}

async function refresh(): Promise<void> {
  // The sign-in screen has text too, so the call needs no account.
  const answer = await callEdge("consumer-texts-get", { app: thisApp === "wallet" ? "wallet" : "phone", version }, answerSchema, { noAccount: true });
  if (!answer.texts) return;
  show(answer);
  await plain.set(KEY, JSON.stringify(answer));
}

/** Started once by the root layout. */
export function followTexts(): () => void {
  let askedAt = Date.now();
  const ask = () => refresh().catch(() => undefined);
  void restore()
    .catch(() => undefined)
    .then(ask);
  const sub = AppState.addEventListener("change", (state) => {
    if (state !== "active" || Date.now() - askedAt < ASK_AGAIN_MS) return;
    askedAt = Date.now();
    void ask();
  });
  return () => sub.remove();
}
