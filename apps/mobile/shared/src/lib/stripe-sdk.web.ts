// THE BROWSER'S STRIPE (MESITA-8138), first cut: the names the app imports
// from Stripe's phone SDK, so the bundle builds. Nothing pays yet; Stripe.js
// fills these in.

const unbuilt = { error: { code: "Failed", message: "Cards are not available on the web yet." } };

export const initStripe = async (_options: unknown): Promise<void> => {};
export const handleURLCallback = async (_url: string): Promise<boolean> => false;
export const handleNextAction = async (_secret: string) => unbuilt;
export const handleNextActionForSetup = async (_secret: string) => unbuilt;
export const initPaymentSheet = async (_options: unknown) => unbuilt;
export const presentPaymentSheet = async () => unbuilt;
export const retrieveSetupIntent = async (_secret: string) => ({ ...unbuilt, setupIntent: undefined });
export const isPlatformPaySupported = async (_options?: unknown): Promise<boolean> => false;
export const confirmPlatformPayPayment = async (_secret: string, _options: unknown) => unbuilt;
export const PaymentSheet = { CardBrandAcceptance: {}, CollectionMode: {}, AddressCollectionMode: {} };
export const PaymentSheetError = { Canceled: "Canceled", Failed: "Failed", Timeout: "Timeout" };
export const PlatformPay = { ButtonType: { Buy: 0 }, PaymentType: { Immediate: "Immediate" } };
export const PlatformPayButton = (_props: Record<string, unknown>) => null;
