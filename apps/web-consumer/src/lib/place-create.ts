// The paid add's words and decisions (MESITA-5180), kept pure so the money
// rules are tested without a screen: the price as the guest reads it, a
// refused start in the guest's words, and what the return screen says for
// each payment status. Never the word "fee".

import type {
  PlaceCreateOption,
  PlaceCreatePayment,
  PlaceCreatePlan,
  StartPlaceCreateAnswer,
} from "@/lib/api/place-create";
import { EFError } from "@/lib/api/_invoke";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { href } from "@/lib/routes/href";
import { placeHref } from "@/lib/place-route";
import { wordsLanguage } from "@/i18n/language";

/** "US$1", "US$1.50": dollars, never a bare "$" (it reads as pesos in
 *  Mexico); whole dollars drop the cents. */
export function placeCreatePrice(cents: number): string {
  return moneyLabel(cents, "USD");
}

/** A refused start, in the guest's words (English). */
export const START_REFUSED: Record<string, string> = {
  sign_in: "Sign in to add a place to Mesita.",
  create_off: "Adding places is paused right now. Try again later.",
  verdict: "This place can't be added to Mesita.",
  too_many_open:
    "You have a few payments still open. Finish one, or wait 30 minutes, then try again.",
  slow_down: "Too many tries from this network. Try again in an hour.",
  create_quota_exceeded:
    "You've reached the daily limit for adding new places. Try again tomorrow.",
  invalid: "Couldn't start this payment. Try again.",
  stripe_unavailable: "Payments aren't available right now. Try again soon.",
  limit_unavailable: "Couldn't start this payment. Try again soon.",
  network: "Couldn't reach Mesita. Check your connection and try again.",
  plans_off: "Plans aren't on sale with a new place right now. Close this and try again.",
  partner_code_unavailable: "The code could not be checked. Try again.",
};

/** The same refusals in Spanish (MESITA-5879): an es guest reads every one. */
export const START_REFUSED_ES: Record<string, string> = {
  sign_in: "Inicia sesión para agregar un lugar a Mesita.",
  create_off: "Agregar lugares está en pausa. Inténtalo más tarde.",
  verdict: "Este lugar no se puede agregar a Mesita.",
  too_many_open:
    "Tienes algunos pagos abiertos. Termina uno, o espera 30 minutos, y vuelve a intentarlo.",
  slow_down: "Demasiados intentos desde esta red. Inténtalo en una hora.",
  create_quota_exceeded:
    "Llegaste al límite diario para agregar lugares nuevos. Inténtalo mañana.",
  invalid: "No pudimos iniciar este pago. Inténtalo de nuevo.",
  stripe_unavailable: "Los pagos no están disponibles ahora. Inténtalo pronto.",
  limit_unavailable: "No pudimos iniciar este pago. Inténtalo pronto.",
  network: "No pudimos conectar con Mesita. Revisa tu conexión e inténtalo de nuevo.",
  plans_off: "Los planes no están a la venta con un lugar nuevo ahora. Cierra esto y vuelve a intentarlo.",
  partner_code_unavailable: "No pudimos revisar el código. Inténtalo de nuevo.",
};

/** The same refusals in Brazilian Portuguese (MESITA-5899). */
export const START_REFUSED_PT: Record<string, string> = {
  sign_in: "Entre para adicionar um lugar ao Mesita.",
  create_off: "Adicionar lugares está pausado agora. Tente mais tarde.",
  verdict: "Este lugar não pode ser adicionado ao Mesita.",
  too_many_open:
    "Você tem alguns pagamentos em aberto. Conclua um, ou espere 30 minutos, e tente de novo.",
  slow_down: "Muitas tentativas desta rede. Tente de novo em uma hora.",
  create_quota_exceeded:
    "Você chegou ao limite diário para adicionar lugares novos. Tente amanhã.",
  invalid: "Não foi possível iniciar este pagamento. Tente de novo.",
  stripe_unavailable: "Os pagamentos não estão disponíveis agora. Tente em breve.",
  limit_unavailable: "Não foi possível iniciar este pagamento. Tente em breve.",
  network: "Não foi possível falar com o Mesita. Verifique sua conexão e tente de novo.",
  plans_off: "Os planos não estão à venda com um lugar novo agora. Feche isto e tente de novo.",
  partner_code_unavailable: "Não foi possível verificar o código. Tente de novo.",
};

const START_REFUSED_IN = { en: START_REFUSED, es: START_REFUSED_ES, pt: START_REFUSED_PT } as const;

/** Refusals a second tap may fix; the rest keep Pay off. */
const RETRYABLE = new Set([
  "invalid",
  "stripe_unavailable",
  "limit_unavailable",
  "network",
  "slow_down",
  "partner_code_unavailable",
]);

/** What the confirm does with a start answer. Checkout is reached ONLY
 *  from a `checkout` answer: no answer, no Checkout. */
export type PaidConfirmStep =
  | { go: "checkout"; url: string }
  | { go: "open"; href: string }
  | { go: "free" }
  | { go: "message"; text: string; retry: boolean };

export function paidConfirmStep(
  answer: StartPlaceCreateAnswer,
  locale?: string | null,
): PaidConfirmStep {
  const refusedWords = START_REFUSED_IN[wordsLanguage(locale)];
  switch (answer.kind) {
    case "checkout":
      return { go: "checkout", url: answer.url };
    case "exists":
      return { go: "open", href: placeHref(answer.place.slug || answer.place.id) };
    case "free":
      return { go: "free" };
    case "refused": {
      // The verdict's own reason (too few reviews, not a restaurant) says
      // more than ours; every other code uses our words.
      const text =
        answer.code === "verdict" && answer.error
          ? answer.error
          : (refusedWords[answer.code] ?? refusedWords.invalid);
      return { go: "message", text, retry: RETRYABLE.has(answer.code) };
    }
  }
}

// THREE PRODUCTS, ONE PAYMENT (Genesis H1, MESITA-5745). With the server's
// three options the card lists them as rows to pick one from, Pro picked
// and marked recommended; the pay button carries the picked total and the
// start sends the picked plan. Words in English, Spanish and Brazilian
// Portuguese: "es…" reads Spanish, "pt…" Portuguese (MESITA-5899), any
// other language English.

/** The option the card picks first: the server's recommended one, else
 *  Pro, else the first. */
export function defaultPlaceCreatePlan(options: readonly PlaceCreateOption[]): PlaceCreatePlan {
  const rec = options.find((o) => o.recommended);
  if (rec) return rec.plan;
  return options.some((o) => o.plan === 1) ? 1 : (options[0]?.plan ?? 0);
}

/** The picked option; a plan the list lacks falls back to the default. */
export function pickedPlaceCreateOption(
  options: readonly PlaceCreateOption[],
  plan: PlaceCreatePlan,
): PlaceCreateOption | null {
  return (
    options.find((o) => o.plan === plan) ??
    options.find((o) => o.plan === defaultPlaceCreatePlan(options)) ??
    null
  );
}

const cardLang = wordsLanguage;

const CARD_WORDS = {
  en: {
    title: (name: string) => `Add ${name} to Mesita`,
    line: "Pick one. One payment.",
    recommended: "Recommended",
    pay: (price: string) => `Pay ${price} · Add to Mesita`,
    cancel: "Cancel",
    tryAgain: "Try again",
    add: "Add",
    opening: "Opening checkout…",
    options: "What to buy",
    plan: {
      0: ["The place", "An AI builds its profile; everyone on Mesita sees it"],
      1: ["The place + Premier Pro", "Its profile and a year of high visibility"],
      2: ["The place + Premier Max", "Its profile and a year of max visibility"],
    },
  },
  es: {
    title: (name: string) => `Agrega ${name} a Mesita`,
    line: "Elige una opción. Un solo pago.",
    recommended: "Recomendado",
    pay: (price: string) => `Paga ${price} · Agregar a Mesita`,
    cancel: "Cancelar",
    tryAgain: "Intentar de nuevo",
    add: "Agregar",
    opening: "Abriendo el pago…",
    options: "Qué comprar",
    plan: {
      0: ["El lugar", "Una IA crea su perfil y todos en Mesita lo ven"],
      1: ["El lugar + Premier Pro", "Su perfil y un año de alta visibilidad"],
      2: ["El lugar + Premier Max", "Su perfil y un año de máxima visibilidad"],
    },
  },
  pt: {
    title: (name: string) => `Adicione ${name} ao Mesita`,
    line: "Escolha uma opção. Um só pagamento.",
    recommended: "Recomendado",
    pay: (price: string) => `Pague ${price} · Adicionar ao Mesita`,
    cancel: "Cancelar",
    tryAgain: "Tentar de novo",
    add: "Adicionar",
    opening: "Abrindo o pagamento…",
    options: "O que comprar",
    plan: {
      0: ["O lugar", "Uma IA cria o perfil e todos no Mesita o veem"],
      1: ["O lugar + Premier Pro", "O perfil e um ano de alta visibilidade"],
      2: ["O lugar + Premier Max", "O perfil e um ano de visibilidade máxima"],
    },
  },
} as const;

/** The card's own words in the guest's language: the three-option card's
 *  title, line and rows, and every card's buttons (MESITA-5879). */
export function placeCreateCardWords(locale: string | null | undefined) {
  const w = CARD_WORDS[cardLang(locale)];
  return {
    title: w.title,
    line: w.line,
    recommended: w.recommended,
    pay: w.pay,
    cancel: w.cancel,
    tryAgain: w.tryAgain,
    add: w.add,
    opening: w.opening,
    options: w.options,
  };
}

/** The pricing read the paid card trusts (MESITA-5879). A read that said
 *  adding is free (paid:false) went stale once the create answered 402:
 *  undefined makes the card read pricing again for its options. */
export function pricingForPaidCard<T extends { paid: boolean }>(
  pricing: T | null | undefined,
): T | null | undefined {
  return pricing && !pricing.paid ? undefined : pricing;
}

/** One option's row: its name, what it includes in one line, its total in
 *  the shared money format (never a bare "$"). */
export function placeCreateOptionRow(
  option: PlaceCreateOption,
  locale: string | null | undefined,
): { title: string; line: string; total: string } {
  const [title, line] = CARD_WORDS[cardLang(locale)].plan[option.plan];
  return { title, line, total: placeCreatePrice(option.total_cents) };
}

/** Where Stripe returns: Add a place's done page; the server appends
 *  `?place_create=<row_id>` (and `&cancel=1` on cancel). */
export function placeCreateReturnUrl(origin: string): string {
  return `${origin}${href("searchAddDone")}`;
}

/** Ask again every 2 s for up to 30 s (contract). */
export const RETURN_POLL_MS = 2_000;
export const RETURN_POLL_FOR_MS = 30_000;

/** What the return screen shows. `poll` asks again; `open` leaves for the
 *  place. */
export type ReturnView =
  | { kind: "open"; href: string }
  | { kind: "poll" }
  | { kind: "done"; tone: "ok" | "info" | "error"; title: string; line: string };

const STILL_GOING = new Set(["open", "paid", "creating"]);

export function placeCreateReturnView(
  payment: PlaceCreatePayment,
  opts: { elapsedMs: number; cancelled: boolean },
): ReturnView {
  const name = payment.name?.trim() || "this place";
  const price = placeCreatePrice(payment.amount_cents);
  if (payment.status === "created" && payment.place) {
    return {
      kind: "open",
      href: placeHref(payment.place.slug || payment.place.id),
    };
  }
  if (payment.status === "refunded" || payment.status === "refund_pending") {
    return {
      kind: "done",
      tone: "error",
      title: "Couldn't add this place",
      line: `We couldn't add ${name}. Your ${price} is on its way back.`,
    };
  }
  if (payment.status === "expired" || (opts.cancelled && payment.status === "open")) {
    return {
      kind: "done",
      tone: "info",
      title: "Payment not finished",
      line: "Your payment didn't finish. Nothing was charged.",
    };
  }
  if (payment.status === "disputed") {
    return {
      kind: "done",
      tone: "info",
      title: "Payment under review",
      line: `This payment for ${name} is under review.`,
    };
  }
  // open · paid · creating (and a `created` with no place yet): ask again
  // until 30 s, then the cron finishes it.
  if (
    (STILL_GOING.has(payment.status) || payment.status === "created") &&
    opts.elapsedMs < RETURN_POLL_FOR_MS
  ) {
    return { kind: "poll" };
  }
  return {
    kind: "done",
    tone: "ok",
    title: "Adding your place",
    line: `We're adding ${name}. It'll be on Mesita in a few minutes.`,
  };
}

const TRANSIENT_4XX: ReadonlySet<number> = new Set([401, 408, 429]);

/** One failed status read on the return screen (MESITA-6070). The guest has
 *  already paid, so a dropped connection or a 5xx says nothing about the
 *  payment: `retry` asks again until 30 s, then the same "in a few minutes"
 *  view a slow payment gets. 401 (a lapsed session), 408 and 429 are as
 *  transient as a 5xx. Only a definite 4xx (404 not found, 403 not theirs,
 *  any other) is `failed` (MESITA-6232). */
export function placeCreateReadFailureView(
  err: unknown,
  elapsedMs: number,
): "retry" | "failed" | ReturnView {
  if (
    err instanceof EFError &&
    err.status !== null &&
    err.status >= 400 &&
    err.status < 500 &&
    !TRANSIENT_4XX.has(err.status)
  ) {
    return "failed";
  }
  if (elapsedMs < RETURN_POLL_FOR_MS) return "retry";
  return {
    kind: "done",
    tone: "ok",
    title: "Adding your place",
    line: "We're adding this place. It'll be on Mesita in a few minutes.",
  };
}
