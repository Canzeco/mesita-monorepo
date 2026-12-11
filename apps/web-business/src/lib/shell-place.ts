"use client";

// The place the side menu names (MESITA-3136). The console layout only knows
// the places you run, so Mesita staff opening any other place saw "Place".
// The place layout, which reads the place anyway, hands its name and photo
// here; the menu reads it with useSyncExternalStore.
//
// Places can also pick it without opening the place (Pato, MESITA-3152:
// "you change what is the currently selected place"), and the pick is
// remembered on this browser, so the menu keeps it after a reload.

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { placeIdFromPathname } from "@/lib/routes";
import { shellPlaceStatus } from "@/lib/shell-place-check";
import { paymentsOn } from "@/lib/onboarding";

export type NamedPlace = { id: string; name: string | null; photo: string | null };

/** MESITA-3384: the open place's Stripe account cannot charge yet, so the menu
 *  draws one quiet dot on Payments. Set only by the place layout, which read
 *  it from the server; never remembered across reloads. */
let connectStripeFor: string | null = null;
/** MESITA-5661: the place whose Stripe account the server said charges, asked
 *  AFTER the layout's read. The layout reads the stored Stripe snapshot before
 *  business-payments-get refreshes it, so on the load that follows Stripe's
 *  setup it can still say "connect Stripe"; Offers and Onboard ask again after
 *  the refresh and say so here. It wins over the layout's older answer until
 *  the layout itself says the account charges. */
let stripeReadyFor: string | null = null;
/** MESITA-5683: each place's Manage gate as the server last answered it in
 *  this visit (placeOnboarded): false lists Onboard in place of Offers and
 *  Credit while `genesis_onboard` is on. Answered by the place layout, by
 *  Offers, Credit and Onboard after the Stripe refresh, and by the menu's own
 *  re-read on a navigation while the answer is "not yet" (MESITA-5865: a
 *  layout is not read again on a navigation, so an approval would otherwise
 *  show only on the next load). The last answer wins over the one the console
 *  layout served with the place list (`needsOnboarding`'s `served`). Never
 *  remembered across reloads. */
const onboardedAnswer = new Map<string, boolean>();
/** MESITA-5737: the open place's newest credit line decision nobody who runs
 *  the place has read yet, as the place layout read it (business-place-get's
 *  `credit_decision`): the menu draws a dot on the row whose page shows it.
 *  Set only by the place layout; never remembered across reloads. */
let creditDecisionFor: { placeId: string; lineId: string; decision: "approved" | "rejected" } | null = null;
/** Lines whose decision a page showed in this visit: the dot goes at once,
 *  without waiting for the layout's next read (it is not read again on a
 *  navigation). */
const creditDecisionShown = new Set<string>();

/** MESITA-6729: each place's payments steps as the server last answered them
 *  in this visit (the place layout, then Payments after its Stripe refresh).
 *  Payments are on once Stripe charges and the Credit Account is signed;
 *  a place nobody answered for counts as on. Never remembered across reloads. */
const paymentsAnswer = new Map<string, { stripe: boolean | null; signed: boolean | null }>();

const STORE_KEY = "mesita.business.selected-place";

function readStored(): NamedPlace | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<NamedPlace>) : null;
    return v && typeof v.id === "string" ? { id: v.id, name: v.name ?? null, photo: v.photo ?? null } : null;
  } catch {
    return null;
  }
}

let current: NamedPlace | null = typeof window === "undefined" ? null : readStored();
const listeners = new Set<() => void>();

/** MESITA-3590: the pick the server has confirmed opens, this visit. A pick
 *  read back from localStorage is unconfirmed until the place layout names
 *  it, or a staff check (useTrustedShellPlace) answers "open". */
let confirmedId: string | null = null;
/** Ids a staff check is already asking about, so a re-render asks once. */
const checking = new Set<string>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function set(next: NamedPlace | null, connectStripe = false) {
  const nudge = connectStripe && next ? next.id : null;
  if (current?.id === next?.id && current?.name === next?.name && current?.photo === next?.photo && nudge === connectStripeFor) return;
  // A fresh object, so the snapshot changes when only the nudge does.
  current = next ? { id: next.id, name: next.name, photo: next.photo } : null;
  connectStripeFor = nudge;
  try {
    if (next) window.localStorage.setItem(STORE_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(STORE_KEY);
  } catch {
    // Private windows and blocked storage: the pick lasts this visit only.
  }
  for (const fn of listeners) fn();
}

function confirm(id: string) {
  if (confirmedId === id) return;
  confirmedId = id;
  for (const fn of listeners) fn();
}

/** Makes this the place the side menu works on (MESITA-3152). */
export function selectShellPlace(place: NamedPlace) {
  set(place);
}

/** Drops the remembered pick if it is this place (MESITA-3590: it 404'd). */
export function forgetShellPlace(id: string) {
  if (current?.id !== id) return;
  if (confirmedId === id) confirmedId = null;
  set(null);
}

/** The place the open page shows, or null. */
export function useShellPlace(): NamedPlace | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

/**
 * The remembered pick, checked the same way for everyone (MESITA-3590).
 * It counts while you run the place, or once the server has confirmed it
 * opens this visit. Mesita staff open places they do not run, so for them
 * an unconfirmed pick is asked about once; "gone" forgets it, a failed read
 * keeps it as before. Until then the menu falls back to the places you run.
 */
export function useTrustedShellPlace(isSuperAdmin: boolean, runIds: readonly string[]): NamedPlace | null {
  const stored = useShellPlace();
  const confirmed = useSyncExternalStore(subscribe, () => confirmedId, () => null);
  const id = stored?.id ?? null;
  const runs = id !== null && runIds.includes(id);
  const askStaff = isSuperAdmin && id !== null && !runs && confirmed !== id;

  useEffect(() => {
    if (!askStaff || id === null || checking.has(id)) return;
    checking.add(id);
    shellPlaceStatus(id)
      .then((status) => {
        if (status === "gone") forgetShellPlace(id);
        else confirm(id);
      })
      .catch(() => confirm(id))
      .finally(() => checking.delete(id));
  }, [askStaff, id]);

  if (!stored) return null;
  return runs || confirmed === stored.id ? stored : null;
}

/** Whether the menu shows the Connect Stripe dot on this place's Payments. */
export function needsStripeConnect(placeId: string | null): boolean {
  return !!placeId && connectStripeFor === placeId && stripeReadyFor !== placeId;
}

/** The server said, after the Stripe refresh, that this place's account
 *  charges: the dot goes away now (MESITA-5661). */
export function markStripeReady(id: string) {
  if (stripeReadyFor === id) return;
  stripeReadyFor = id;
  // A fresh object, so the menu's snapshot changes and it draws again.
  if (current) current = { ...current };
  for (const fn of listeners) fn();
}

/** MESITA-5737: the words the menu's dot says for this place's unread credit
 *  line decision, or null when there is none to tell. */
export function creditDecisionDot(placeId: string | null): string | null {
  const d = creditDecisionFor;
  if (!placeId || !d || d.placeId !== placeId || creditDecisionShown.has(d.lineId)) return null;
  return d.decision === "approved" ? "Credit line approved" : "Credit line not approved";
}

function setCreditDecision(next: typeof creditDecisionFor) {
  const same =
    creditDecisionFor?.placeId === next?.placeId && creditDecisionFor?.lineId === next?.lineId && creditDecisionFor?.decision === next?.decision;
  if (same) return;
  creditDecisionFor = next;
  // A fresh object, so the menu's snapshot changes and it draws again.
  if (current) current = { ...current };
  for (const fn of listeners) fn();
}

/** A page showed this decision's notice: the dot goes now (MESITA-5737). */
export function markCreditDecisionShown(lineId: string) {
  if (creditDecisionShown.has(lineId)) return;
  creditDecisionShown.add(lineId);
  if (current) current = { ...current };
  for (const fn of listeners) fn();
}

/** Whether the menu lists Onboard in place of Offers and Credit for this
 *  place (MESITA-5683). `served` is the console layout's answer from the
 *  place list (MESITA-5865), right from the first frame; an answer read in
 *  this visit since wins. Only a "not onboarded" hides them: a place nobody
 *  answered for (Mesita staff on a place they do not run, until its layout
 *  answers) keeps Offers and Credit. */
export function needsOnboarding(placeId: string | null, served?: boolean): boolean {
  if (!placeId) return false;
  return (onboardedAnswer.get(placeId) ?? served) === false;
}

/** The server's answer for this place: onboarded, or not yet (MESITA-5683). */
export function markOnboarded(id: string, onboarded: boolean) {
  if (onboardedAnswer.get(id) === onboarded) return;
  onboardedAnswer.set(id, onboarded);
  // A fresh object, so the menu's snapshot changes and it draws again.
  if (current) current = { ...current };
  for (const fn of listeners) fn();
}

/** Whether this place's money pages are locked (MESITA-6729): the server said
 *  Stripe does not charge or the Credit Account is unsigned. Payments' fresh
 *  "Stripe charges" (markStripeReady) wins over the layout's older read. */
export function paymentsLocked(placeId: string | null): boolean {
  if (!placeId) return false;
  const a = paymentsAnswer.get(placeId);
  if (!a) return false;
  return !paymentsOn({ stripe_ready: stripeReadyFor === placeId ? true : a.stripe, credit_account_signed: a.signed });
}

/** The server's payments steps for this place (MESITA-6729). */
export function markPayments(id: string, stripe: boolean | null, signed: boolean | null) {
  const was = paymentsAnswer.get(id);
  if (was?.stripe === stripe && was?.signed === signed) return;
  paymentsAnswer.set(id, { stripe, signed });
  if (current) current = { ...current };
  for (const fn of listeners) fn();
}

/** The menu and the lock read the answer with this hook, so they draw again
 *  when it changes. */
export function usePaymentsLocked(placeId: string | null): boolean {
  return useSyncExternalStore(subscribe, () => paymentsLocked(placeId), () => false);
}

/** Rendered by Payments with its read after the Stripe refresh (MESITA-6729). */
export function ShellPayments({ id, stripe, signed }: { id: string; stripe: boolean | null; signed: boolean | null }) {
  useEffect(() => markPayments(id, stripe, signed), [id, stripe, signed]);
  return null;
}

/** What the place layout read from the server: the place it names, whether
 *  its Stripe account cannot charge yet, and whether it is onboarded. When
 *  the layout itself says the account charges it has caught up with the mark,
 *  so the mark is dropped and a later "connect Stripe" from the layout is
 *  believed. */
export function nameShellPlace(
  place: NamedPlace,
  connectStripe: boolean,
  onboarded = true,
  creditDecision: { lineId: string; decision: "approved" | "rejected" } | null = null,
) {
  if (!connectStripe && stripeReadyFor === place.id) stripeReadyFor = null;
  set(place, connectStripe);
  markOnboarded(place.id, onboarded);
  setCreditDecision(creditDecision ? { placeId: place.id, ...creditDecision } : null);
  // The place layout read it from the server: it opens.
  confirm(place.id);
}

/** Rendered by Offers and Onboard when their read after the Stripe refresh
 *  says the account charges. */
export function ShellStripeReady({ id }: { id: string }) {
  useEffect(() => markStripeReady(id), [id]);
  return null;
}

/** Rendered by Offers, Credit and Onboard with what they read after the
 *  Stripe refresh (MESITA-5683): the menu's Manage rows follow on this load. */
export function ShellOnboarded({ id, onboarded }: { id: string; onboarded: boolean }) {
  useEffect(() => markOnboarded(id, onboarded), [id, onboarded]);
  return null;
}

/** Rendered by the place layout: names its place in the side menu. */
export function ShellPlaceName({
  id,
  name,
  photo,
  connectStripe = false,
  onboarded = true,
  creditDecisionLine = null,
  creditDecision = null,
  stripeReady = null,
  accountSigned = null,
}: NamedPlace & {
  connectStripe?: boolean;
  onboarded?: boolean;
  /** MESITA-6729: the layout's read of the two payments steps (null: unread). */
  stripeReady?: boolean | null;
  accountSigned?: boolean | null;
  /** MESITA-5737: the unread decision's line and what Mesita decided. */
  creditDecisionLine?: string | null;
  creditDecision?: "approved" | "rejected" | null;
}) {
  useEffect(() => {
    const decision = creditDecisionLine && creditDecision ? { lineId: creditDecisionLine, decision: creditDecision } : null;
    nameShellPlace({ id, name, photo }, connectStripe, onboarded, decision);
    markPayments(id, stripeReady, accountSigned);
  }, [id, name, photo, connectStripe, onboarded, creditDecisionLine, creditDecision, stripeReady, accountSigned]);
  return null;
}

/** Rendered by the place's not-found page: a pick that 404s is forgotten,
 *  so the menu stops naming a place that is gone (MESITA-3590). */
export function ForgetShellPlace() {
  const id = placeIdFromPathname(usePathname() ?? "");
  useEffect(() => {
    if (id) forgetShellPlace(id);
  }, [id]);
  return null;
}
