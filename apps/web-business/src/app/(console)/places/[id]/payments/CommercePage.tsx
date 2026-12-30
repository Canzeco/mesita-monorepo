import { getPlacePayments } from "@/lib/api/payments";
import { flagOn } from "@/lib/identity";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { redirect } from "next/navigation";
import { commerceHref, commerceLanding, type CommerceView as View, placeCodeUrl, placeTabHref } from "@/lib/routes";
import { ShellOnboarded, ShellStripeReady } from "@/lib/shell-place";
import { HandCoinsIcon } from "@phosphor-icons/react/dist/ssr";
import { ComingSoon } from "@/components/shell/ComingSoon";
import { HideSubPages } from "@/lib/sub-pages-hidden";
import { SetUpPaymentsPanel } from "@/components/shell/PaymentsLock";
import { LoadFailed } from "@/components/shell/Page";
import { getConsoleLanguage, getServerT } from "@/i18n/server";
import { qrSvg } from "@/lib/place-qr";
import { PaymentsPanel } from "./PaymentsPanel";
import { CapitalPanel } from "./CapitalPanel";
import { OnboardingView } from "./OnboardingView";
import { CommerceEnded } from "./CommerceEnded";
import { CommerceRefunds } from "./CommerceRefunds";
import { CreditBar } from "./CreditBar";
import { SpecialBar } from "./SpecialBar";
import { SetupPanel } from "./SetupPanel";
import { CreditDecisionNotice } from "./CreditDecisionNotice";
import { PlaceSheet } from "./PlaceSheet";

// Commerce (MESITA-7111; its address and code keep the name payments). Mesita
// never bills a place (MESITA-5423). Configuration only (MESITA-3596): the
// owner's money and its log are Activity's.
// FOUR PAGES of the menu's Partner (MESITA-7260, MESITA-8162), each with its
// address, drawn here by `view`:
//   setup      Account: the steps (./OnboardingView) until the place is
//              onboarded, then the accounts they opened (./SetupPanel)
//   manage     Prepaid Vouchers: what guests can buy (./PaymentsPanel); until
//              the place is onboarded, a padlock and "Activate Payments first"
//   capital    Capital: Growth capacity, how much of it is in use and its
//              requests (./SpecialBar, ./CapitalPanel). In the steps both are
//              Account's, and this is the padlock. While the server sends no
//              `special` it says Mesita Capital isn't available yet
//   qr         QR: the sheet the place prints for its guests (./PlaceSheet,
//              MESITA-8190); the padlock too until the place is onboarded
// Partner's last page is ../card. Google is the menu's own page, ./google.
// Ending the account is Settings › Place's (MESITA-7751).
// `/payments` alone has no view: it opens the one the place needs now
// (commerceLanding), so the steps still swap to the switches when the owner
// accepts a line. An ended account is one page at every address
// (./CommerceEnded); its bar keeps only Account and Card.
// "Onboarded" is the code's one rule, placeOnboarded: the place has held an
// live balance limit. One-way (MESITA-5865); an unread step counts as
// onboarded, so a failed read never hides the switches.
// The account drawn here is fresh from Stripe (business-payments-get). The
// menu's Connect Stripe dot comes from the layout's older read, so when the
// two disagree the place is asked once more (MESITA-5661) and the dot goes on
// this load; `getManagePlace` is the layout's request-cached read, no new call.
export async function CommercePage({ id, view: asked, stripe }: { id: string; view?: View; stripe?: string }) {
  const [t, manage, payments, bids] = await Promise.all([getServerT(), getManagePlace(id), getPlacePayments(id), flagOn("bids")]);
  const stripeView = manage ? await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled) : null;
  const onboarded = stripeView ? placeOnboarded(stripeView.onboarding) : null;
  const back = stripe === "return" ? "return" : stripe === "refresh" ? "refresh" : null;
  const inSteps = onboarded === false && stripeView !== null;
  const view = asked ?? commerceLanding(!inSteps, back !== null);
  // Where the Growth capacity row is drawn: Account in the steps, then Capital.
  const capitalView: View = inSteps ? "setup" : "capital";
  const ended = payments.ok && payments.data.commerce && payments.data.commerce.status !== "open" ? payments.data.commerce : null;
  // What the place sells is Prepaid Vouchers, at `manage`. An
  // address with no view that lands there moves to it, so the
  // header reads the page from its address. An ended account stays one page.
  if (asked === undefined && view === "manage" && !ended) redirect(commerceHref(id, "manage"));
  return (
    // One full-width column (MESITA-6298).
    <div className="flex flex-col gap-4 sm:gap-6">
      {stripeView?.canSell === true ? <ShellStripeReady id={id} /> : null}
      {onboarded !== null ? <ShellOnboarded id={id} onboarded={onboarded} /> : null}
      {/* An ended account is one page: the bar drops the pages it closed (MESITA-7676). */}
      {ended ? <HideSubPages /> : null}
      {/* MESITA-7239: what is left to sell, over both Account and Prepaid Vouchers. */}
      {payments.ok && !ended && view !== "capital" && view !== "qr" ? <CreditBar placeId={id} payments={payments.data} t={t} /> : null}
      {/* MESITA-7726: the other capacity, over its own row, only when the server sent `special`. */}
      {payments.ok && payments.data.special && !ended && view === capitalView ? <SpecialBar placeId={id} view={capitalView} special={payments.data.special} t={t} /> : null}
      {manage?.creditDecision ? <CreditDecisionNotice placeId={id} decision={manage.creditDecision} /> : null}
      {payments.ok && payments.data.special?.decision ? <CreditDecisionNotice placeId={id} decision={payments.data.special.decision} special openCapital={!ended && !inSteps && view !== "capital"} /> : null}
      {!payments.ok ? (
        // A failed read: the kit's LoadFailed (MESITA-5795).
        <LoadFailed title={t("offers.loadError")} message={payments.error} retryHref={placeTabHref(id, "payments")} />
      ) : ended ? (
        // MESITA-7124: the account ended; its debt is paid here, and nothing else
        // works until the next one.
        <>
          <CommerceEnded placeId={id} account={ended} timezone={payments.data.timezone} />
          {/* MESITA-8053: each guest's refund, for the owner; nothing to press. */}
          {ended.refunds?.rows.length ? <CommerceRefunds refunds={ended.refunds} /> : null}
        </>
      ) : view === "capital" && !payments.data.special ? (
        // Mesita Capital is not open: the server sent nothing of it.
        <ComingSoon icon={HandCoinsIcon} title={t("tabs.capitalSoonTitle")} body={t("tabs.capitalSoonBody")} />
      ) : inSteps ? (
        view === "setup" ? (
          <OnboardingView placeId={id} onboarding={stripeView.onboarding} initial={payments.data} back={back} />
        ) : (
          <SetUpPaymentsPanel placeId={id} body={t(view === "capital" ? "offers.capitalLockedBody" : view === "qr" ? "commerce.sheet.locked" : "offers.lockedBody")} />
        )
      ) : view === "capital" ? (
        <CapitalPanel placeId={id} initial={payments.data} />
      ) : view === "qr" ? (
        <PlaceSheet url={placeCodeUrl(id)} svg={qrSvg(placeCodeUrl(id))} name={manage?.place.name ?? ""} language={(await getConsoleLanguage()).language === "es-MX" ? "es" : "en"} />
      ) : view === "setup" ? (
        <SetupPanel placeId={id} initial={payments.data} back={back} />
      ) : (
        <PaymentsPanel placeId={id} initial={payments.data} bids={bids} />
      )}
    </div>
  );
}
