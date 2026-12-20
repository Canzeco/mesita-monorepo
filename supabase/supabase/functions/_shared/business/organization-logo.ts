// The work of business-organization-logo-upload (MESITA-7537): one image in,
// checked as a place photo is (its size, then OpenAI's moderation,
// MESITA-6908), stored, and saved as the organization's logo. The one it
// replaces is deleted. A refused image is never written to Storage.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { runInBackground } from "../core/background.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { type CheckDeps, checkPhoto, refusalResponse } from "../edition/check.ts";
import type { EditionConfig } from "../edition/edition-config.ts";
import { photoTooLarge } from "../places/business-photo-store.ts";
import { sniffImageType } from "../places/photo-upload.ts";
import { dropLogo, LOGO_BUCKET, logoFolder } from "./organization-logo-file.ts";
import { ownedOrganization, writeOrganization } from "./organization-save.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-logo-upload";
const FAILED = "The logo was not saved. Try again.";

export async function saveOrganizationLogo(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  id: string,
  file: File,
  deps: CheckDeps & { config: EditionConfig; after?: (task: Promise<unknown>) => void },
): Promise<Response> {
  try {
    const organization = await ownedOrganization(admin, user, id);
    if (organization instanceof Response) return organization;

    const max = deps.config.max_photo_mb;
    if (file.size === 0 || file.size > max * 1024 * 1024) return photoTooLarge(max);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImageType(bytes);
    if (!type) return json({ ok: false, code: "not_a_photo", error: "Use a JPG, PNG or WEBP image" }, 400);
    const verdict = await checkPhoto(admin, { door: "organization-logo", userId: user.id, placeId: null }, { bytes, mime: type.mime }, deps);
    const refused = refusalResponse("photo", verdict);
    if (refused) return refused;

    const path = `${logoFolder(id)}${Date.now()}-${crypto.randomUUID()}.${type.ext}`;
    const bucket = admin.storage.from(LOGO_BUCKET);
    const { error: upErr } = await bucket.upload(path, bytes, { contentType: type.mime, upsert: false, cacheControl: "31536000" });
    if (upErr) return failWithRequestId(FN, FAILED, upErr, { step: "upload" });
    const logo = bucket.getPublicUrl(path).data.publicUrl;
    const after = deps.after ?? runInBackground;
    const { error } = await writeOrganization(admin, id, { logo });
    if (error) {
      after(dropLogo(admin, id, logo));
      return failWithRequestId(FN, FAILED, error, { step: "save" });
    }
    after(dropLogo(admin, id, organization.logo));
    await recordOrganizationChange(admin, { source: FN, action: "organization_update", actorId: user.id, organizationId: id, target: { logo } });
    return json({ ok: true, logo });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
}
