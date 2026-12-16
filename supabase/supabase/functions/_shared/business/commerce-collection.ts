// An unpaid Commerce account in collection (MESITA-7130): staff send it to an
// agency or a law firm, take it back, say the money could not be recovered
// (MESITA-7180), write down the notices they gave by hand, and download its
// case file. Dark behind the `commerce_terminate` flag, which every function
// in the database checks too. Nothing here moves money or runs by itself, and
// only not_recovered tells anyone: the guests whose Refund it was.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { runInBackground } from "../core/background.ts";
import { sendRefundNotices } from "../refunds/refund-notices.ts";
import { isUuid } from "../places/place-id.ts";
import { CASE_FILE_LANGS, caseFile, type CaseFileLang } from "./case-file.ts";
import { TERMINATE_OFF } from "./commerce-terminate.ts";

const REFUSALS: Record<string, [number, string]> = {
  bad_request: [400, "Bad request"],
  agency_required: [400, "Write the name of the agency or law firm"],
  note_required: [400, "Write a note"],
  bad_date: [400, "Pick the day it was given, today or before"],
  not_available: [404, TERMINATE_OFF.error],
  no_account: [404, "This place has no such Commerce account"],
  not_ended: [409, "This Commerce account is open"],
  not_payment_due: [409, "Only an account with its payment due goes to collection. Reload the page"],
  not_in_collection: [409, "This account is not in collection. Reload the page"],
  already_not_recovered: [409, "Staff already said this debt could not be recovered. Reload the page"],
  payment_in_review: [409, "A payment of this debt is under review. Decide about it first"],
  no_guarantor: [409, "Nobody signed as this account's guarantor"],
};

function refuse(code: string): Response {
  const [status, error] = REFUSALS[code] ?? [409, "That did not go through. Try again"];
  return json({ ok: false, code, error }, status);
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

async function call(admin: SupabaseClient, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return (data ?? { ok: false, code: "bad_request" }) as Record<string, unknown>;
}

/** What was written, for the admin's event. */
export type CollectionMove = { place_id: string; commerce_account_id: string; action: string; agency: string | null; note: string };

/** One action on one ended account, then its history as it stands. The caller
 *  proved `by` is a super admin; `onMoved` runs after a write. */
export async function handleCollection(
  admin: SupabaseClient,
  by: string,
  input: Record<string, unknown>,
  onMoved: (m: CollectionMove) => Promise<void>,
): Promise<Response> {
  const { place_id: placeId, commerce_account_id: accountId, action } = input;
  if (!isUuid(placeId) || !isUuid(accountId) || typeof action !== "string") return refuse("bad_request");
  const at = { p_place_id: placeId, p_commerce_account_id: accountId };
  const [note, agency] = [text(input.note), text(input.agency)];
  if (action === "send" || action === "take_back" || action === "not_recovered") {
    const done = await call(admin, "commerce_collection_move", { ...at, p_action: action, p_agency: agency, p_note: note, p_by: by });
    if (done.ok !== true) return refuse(String(done.code));
    if (action === "not_recovered") runInBackground(sendRefundNotices(admin, { notRecoveredAccountId: accountId }));
  } else if (action === "notice") {
    const sentOn = text(input.sent_on);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sentOn) || Number.isNaN(Date.parse(sentOn))) return refuse("bad_date");
    const done = await call(admin, "commerce_account_notice_add", { ...at, p_sent_to: input.sent_to, p_how: input.how, p_sent_on: sentOn, p_note: note, p_by: by });
    if (done.ok !== true) return refuse(String(done.code));
  } else if (action !== "read") return refuse("bad_request");
  if (action !== "read") await onMoved({ place_id: placeId, commerce_account_id: accountId, action, agency: agency || null, note });

  const { ok, code, ...state } = await call(admin, "commerce_collection_state", at);
  return ok === true ? json({ ok: true, collection: state }) : refuse(String(code));
}

/** The case file. The database writes the download in the history with the
 *  same answer that fills the page, so there is no file without its line. */
export async function handleCaseFile(admin: SupabaseClient, by: string, input: Record<string, unknown>): Promise<Response> {
  const { place_id: placeId, commerce_account_id: accountId, lang } = input;
  if (!isUuid(placeId) || !isUuid(accountId) || !CASE_FILE_LANGS.includes(lang as CaseFileLang)) return refuse("bad_request");
  const data = await call(admin, "commerce_case_file", { p_place_id: placeId, p_commerce_account_id: accountId, p_by: by });
  if (data.ok !== true) return refuse(String(data.code));
  const res = json({ ok: true, ...caseFile(data, lang as CaseFileLang) });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
