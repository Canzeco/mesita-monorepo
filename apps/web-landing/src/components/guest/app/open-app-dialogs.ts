// The guest web's two app modals (MESITA-6664): a button dispatches, the one
// AppDialogs in the shell listens (as Add a place does, open-add-place.ts).
export const APP_DIALOG_EVENT = "mesita:app-dialog";
export type AppDialogKind = "app" | "referrals";

export function openAppDialog(kind: AppDialogKind): void {
  window.dispatchEvent(new CustomEvent(APP_DIALOG_EVENT, { detail: { kind } }));
}
