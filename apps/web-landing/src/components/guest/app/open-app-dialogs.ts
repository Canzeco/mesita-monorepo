// The guest web's app modals (MESITA-6664): a button dispatches, the one
// AppDialogs in the shell listens (as Add a place does, open-add-place.ts).
// Reserve and Discounts (MESITA-6690) ask the guest to use the app for that
// place, so they carry its name.
export const APP_DIALOG_EVENT = "mesita:app-dialog";
export type AppDialogKind = "app" | "referrals" | "reserve" | "discounts" | "like";
export type AppDialogDetail = { kind: AppDialogKind; place?: string };

export function openAppDialog(kind: AppDialogKind, place?: string): void {
  window.dispatchEvent(
    new CustomEvent<AppDialogDetail>(APP_DIALOG_EVENT, { detail: { kind, place } }),
  );
}
