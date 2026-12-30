import { page, type El } from "@/lib/dom";
import i18n from "@/lib/i18n/config";
import { colors, radius, text, weight } from "@/theme";

// THE BROWSER'S STRIPE (MESITA-8140): the names the app imports from Stripe's
// phone SDK, over Stripe.js. Stripe's own frames take the card number and run
// the bank's check; Mesita never sees either. The script comes from Stripe's
// address, as Stripe requires, the first time a payment needs it. No Apple Pay
// or Google Pay here: the app offers a saved card alone.

type Failure = { code?: string; message?: string };
type Element = { mount(into: El): void; destroy(): void; on(event: "ready", then: () => void): void };
type Elements = { create(kind: "payment", options: object): Element };
type Setup = { id: string; payment_method: string | null };
type StripeJs = {
  elements(options: object): Elements;
  confirmSetup(options: object): Promise<{ error?: Failure; setupIntent?: Setup }>;
  confirmCardSetup(secret: string): Promise<{ error?: Failure; setupIntent?: Setup }>;
  handleNextAction(options: { clientSecret: string }): Promise<{ error?: Failure }>;
  retrieveSetupIntent(secret: string): Promise<{ error?: Failure; setupIntent?: Setup }>;
};

declare const window: { Stripe?: (key: string, options?: { stripeAccount: string }) => StripeJs };
declare const location: { href: string };

export const PaymentSheetError = { Canceled: "Canceled", Failed: "Failed", Timeout: "Timeout" };
export const PaymentSheet = {
  AddressCollectionMode: { NEVER: "never" },
  LinkDisplay: { NEVER: "never" },
};

let script: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.Stripe) return Promise.resolve();
  script ??= new Promise<void>((resolve, reject) => {
    const tag = page.add("script", "");
    tag.src = "https://js.stripe.com/v3/";
    tag.onload = () => resolve();
    tag.onerror = () => {
      // Asked again at the next try, not refused for good.
      script = null;
      tag.remove();
      reject(new Error("stripe_unreachable"));
    };
    page.head(tag);
  });
  return script;
}

// One per account: a card is saved on Mesita's, a purchase is on the place's.
const made = new Map<string, StripeJs>();
let current: StripeJs | null = null;

export async function initStripe(o: { publishableKey: string; stripeAccountId?: string }): Promise<void> {
  current = null;
  const key = `${o.publishableKey} ${o.stripeAccountId ?? ""}`;
  let stripe = made.get(key);
  if (!stripe) {
    await loadScript();
    if (!window.Stripe) throw new Error("stripe_unreachable");
    stripe = window.Stripe(o.publishableKey, o.stripeAccountId ? { stripeAccount: o.stripeAccountId } : undefined);
    made.set(key, stripe);
  }
  current = stripe;
}

function started(): StripeJs {
  if (!current) throw new Error("stripe_not_started");
  return current;
}

const failed = (error: Failure | undefined) => (error ? { code: PaymentSheetError.Failed, message: error.message ?? "" } : undefined);

/** The bank's check of a purchase, in Stripe's own window. */
export async function handleNextAction(secret: string) {
  return { error: failed((await started().handleNextAction({ clientSecret: secret })).error) };
}

/** The bank's check of a saved card (a SetupIntent the server confirmed). */
export async function handleNextActionForSetup(secret: string) {
  return { error: failed((await started().confirmCardSetup(secret)).error) };
}

export async function retrieveSetupIntent(secret: string) {
  const { error, setupIntent } = await started().retrieveSetupIntent(secret);
  return { error: failed(error), setupIntent: setupIntent ? { paymentMethodId: setupIntent.payment_method, paymentMethod: null } : undefined };
}

let sheet: { secret: string; save: string } | null = null;

export async function initPaymentSheet(o: { setupIntentClientSecret: string; primaryButtonLabel: string }) {
  sheet = { secret: o.setupIntentClientSecret, save: o.primaryButtonLabel };
  return { error: undefined };
}

const FONT = "font-family:Inter,system-ui,sans-serif;";
const button = (label: string, ground: string, ink: string) =>
  page.add("button", `${FONT}height:50px;border:0;border-radius:25px;cursor:pointer;font-size:${text.base.fontSize}px;font-weight:${weight.semibold};background:${ground};color:${ink};`, label);

/** Add a card: Stripe's card fields in Mesita's window. Resolves once the card
 *  is saved, or as Canceled when the guest leaves. A refusal is said under the
 *  fields, and the guest types again. */
export function presentPaymentSheet(): Promise<{ error?: { code: string; message: string } }> {
  if (!sheet) return Promise.resolve({ error: { code: PaymentSheetError.Failed, message: "" } });
  const stripe = started();
  const { secret, save } = sheet;
  sheet = null;
  return new Promise((resolve) => {
    const before = page.focused();
    const dim = page.add("div", "position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;background:rgba(23,23,23,0.55);");
    const box = page.add("div", `${FONT}box-sizing:border-box;width:100%;max-height:92%;overflow-y:auto;padding:24px 20px 28px;display:flex;flex-direction:column;gap:14px;background:${colors.paper};color:${colors.ink};border-radius:${radius.xl}px ${radius.xl}px 0 0;outline:none;`);
    const title = i18n.t("settings.label.addCard");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", title);
    box.tabIndex = -1;
    const fields = page.add("div", "min-height:180px;");
    const said = page.add("div", `min-height:18px;font-size:${text.sm.fontSize}px;color:${colors.danger};`, "");
    said.setAttribute("role", "alert");
    const main = button(save, colors.ink, colors.onInk);
    const cancel = button(i18n.t("app.label.cancel"), colors.fill, colors.ink);
    box.appendChild(page.add("div", `font-size:${text.base.fontSize}px;font-weight:${weight.semibold};text-align:center;`, title));
    for (const part of [fields, said, main, cancel]) box.appendChild(part);
    dim.appendChild(box);

    const elements = stripe.elements({
      clientSecret: secret,
      locale: i18n.language.startsWith("es") ? "es-419" : "en",
      appearance: {
        theme: "stripe",
        variables: { colorPrimary: colors.ink, colorText: colors.ink, colorTextSecondary: colors.muted, colorDanger: colors.danger, borderRadius: "14px", fontFamily: "Inter, system-ui, sans-serif" },
      },
    });
    const card = elements.create("payment", { layout: "tabs", wallets: { applePay: "never", googlePay: "never", link: "never" } });
    let saving = false;
    let over = false;
    const busy = (on: boolean) => {
      saving = on;
      main.disabled = on;
      cancel.disabled = on;
      main.style.opacity = on ? "0.5" : "1";
    };
    const end = (error?: { code: string; message: string }) => {
      if (over) return;
      over = true;
      card.destroy();
      dim.remove();
      before?.focus();
      resolve({ error });
    };
    const leave = () => {
      if (!saving) end({ code: PaymentSheetError.Canceled, message: "" });
    };
    busy(true);
    saving = false;
    cancel.disabled = false;
    card.on("ready", () => busy(false));
    main.onclick = () => {
      if (saving) return;
      busy(true);
      said.textContent = "";
      void stripe
        .confirmSetup({ elements, redirect: "if_required", confirmParams: { return_url: location.href } })
        .then(({ error }) => {
          if (!error) return end();
          said.textContent = error.message ?? i18n.t("me.methods.saveFailed");
          busy(false);
        })
        .catch(() => {
          said.textContent = i18n.t("me.methods.saveFailed");
          busy(false);
        });
    };
    cancel.onclick = leave;
    dim.onclick = (event) => {
      if (event.target === dim) leave();
    };
    dim.onkeydown = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      leave();
    };
    page.show(dim);
    card.mount(fields);
    box.focus();
  });
}

// What the phone has and a browser build does not offer.
export const handleURLCallback = async (_url: string): Promise<boolean> => false;
export const isPlatformPaySupported = async (_options?: unknown): Promise<boolean> => false;
export const confirmPlatformPayPayment = async (_secret: string, _options: unknown) => ({ error: { code: "Failed", message: "" } });
export const PlatformPay = { ButtonType: { Buy: 0 }, PaymentType: { Immediate: "Immediate" } };
export const PlatformPayButton = (_props: Record<string, unknown>) => null;
