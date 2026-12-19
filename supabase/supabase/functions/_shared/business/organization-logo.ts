// business-organization-logo-set's work past the door (MESITA-7447): the
// logo's bytes pass the same checks as a place's photo, then replace the old
// file.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runInBackground } from "../core/background.ts";
import { json } from "../core/http.ts";
import { checkPhoto, refusalResponse } from "../edition/check.ts";
import type { EditionConfig } from "../edition/edition-config.ts";
import { photoTooLarge } from "../places/business-photo-store.ts";
import { PHOTO_WIDTHS, savePhotoSizes, sizePath } from "../places/photo-sizes.ts";
import { sniffImageType } from "../places/photo-upload.ts";
import type { OrganizationRow } from "./organizations.ts";

const BUCKET = "place-images";

async function dropOldLogo(admin: SupabaseClient, organizationId: string, url: string): Promise<void> {
  const path = url.split(`/${BUCKET}/`)[1];
  if (!path?.startsWith(`organizations/${organizationId}/`)) return;
  const { error } = await admin.storage.from(BUCKET).remove([path, ...PHOTO_WIDTHS.map((w) => sizePath(path, w))]);
  if (error) console.error(`[business-organization-logo-set] old logo stays: ${error.message}`);
}

/** `file` null takes the logo away. */
export async function setOrganizationLogo(
  ctx: { admin: SupabaseClient; supabaseUrl: string; userId: string; config: EditionConfig },
  organization: OrganizationRow,
  file: File | null,
): Promise<Response> {
  const { admin, supabaseUrl, config } = ctx;
  let url: string | null = null;
  if (file) {
    if (file.size === 0 || file.size > config.max_photo_mb * 1024 * 1024) return photoTooLarge(config.max_photo_mb);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImageType(bytes);
    if (!type) return json({ ok: false, code: "not_a_photo", error: "Use a JPG, PNG or WEBP photo" }, 400);
    const verdict = await checkPhoto(admin, { door: "organization-logo", userId: ctx.userId, placeId: null }, { bytes, mime: type.mime }, { config });
    const refused = refusalResponse("photo", verdict);
    if (refused) return refused;
    const path = `organizations/${organization.id}/${crypto.randomUUID()}.${type.ext}`;
    const up = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: type.mime, upsert: false, cacheControl: "31536000" });
    if (up.error) throw new Error(`upload: ${up.error.message}`);
    url = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${BUCKET}/${path}`;
    runInBackground(savePhotoSizes(admin, supabaseUrl, BUCKET, path));
  }
  const saved = await admin.from("organizations").update({ logo_url: url, updated_at: new Date().toISOString() }).eq("id", organization.id);
  if (saved.error) throw new Error(`organizations: ${saved.error.message}`);
  if (organization.logo_url) runInBackground(dropOldLogo(admin, organization.id, organization.logo_url));
  return json({ ok: true, logo_url: url });
}
