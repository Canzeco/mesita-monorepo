// The door of a business-* function that names one place: signed in to Mesita
// Business, a JSON body, and a `place_id` that is a place id. The refusals
// come in that order, 401/403 before 400 (core/request.ts).
//
//   const ctx = await requireBusinessPlace(req);
//   if (ctx instanceof Response) return ctx;
//   const { admin, user, body, placeId } = ctx;
//
// It says nothing about who may touch the place: the function checks the rest
// of its body, then asks requirePlaceAccess (place-access.ts) itself.

import { json, readJson } from "../core/http.ts";
import { requireBusinessRequest, type UserRequest } from "../core/request.ts";
import { isUuid } from "../places/place-id.ts";

type BusinessPlaceRequest = UserRequest & { body: Record<string, unknown>; placeId: string };

/** `code` is the 400's machine code on a bad place_id, for a function whose
 *  refusals all carry one; without it the reply has no `code`. */
export async function requireBusinessPlace(req: Request, code?: string): Promise<BusinessPlaceRequest | Response> {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) {
    return json({ ok: false, ...(code ? { code } : {}), error: "place_id must be a Mesita place id" }, 400);
  }
  return { ...ctx, body: bodyRes.body, placeId };
}
