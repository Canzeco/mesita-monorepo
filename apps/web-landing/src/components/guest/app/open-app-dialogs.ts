// The guest web's app modals (MESITA-6664): a button dispatches, the one
// AppDialogs in the shell listens.
// Reserve and Like (MESITA-6690) ask the guest to use the app for that
// place, so they carry its name; Reserve carries its id too, for Mesita Go
// (`lib/go-site.ts`), which takes the request while its door is open. Buy Credits has no modal (MESITA-8148): it
// opens app.mesita.ai (`lib/app-site.ts`).
export const APP_DIALOG_EVENT = "mesita:app-dialog";
export type AppDialogKind = "reserve" | "like";
export type AppDialogDetail = { kind: AppDialogKind; place?: string; placeId?: string };

export function openAppDialog(kind: AppDialogKind, place?: string, placeId?: string): void {
  window.dispatchEvent(
    new CustomEvent<AppDialogDetail>(APP_DIALOG_EVENT, { detail: { kind, place, placeId } }),
  );
}
