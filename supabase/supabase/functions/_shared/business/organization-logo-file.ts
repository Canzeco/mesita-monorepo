// Where a logo's file lives (MESITA-7537): place-images, under
// organizations/<id>/. Its own module, so clearing a logo needs no photo check.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const LOGO_BUCKET = "place-images";
export const logoFolder = (id: string) => `organizations/${id}/`;

/** Deletes a logo nothing shows any more. Only a file in this organization's
 *  own folder is ever touched; a failure is logged and leaves a stray file. */
export async function dropLogo(admin: SupabaseClient, id: string, url: string | null): Promise<void> {
  const folder = logoFolder(id);
  const at = url?.indexOf(`/${LOGO_BUCKET}/${folder}`) ?? -1;
  if (!url || at < 0) return;
  const name = url.slice(at + LOGO_BUCKET.length + 2 + folder.length);
  if (!/^[\w-]+\.(jpg|png|webp)$/.test(name)) return;
  const { error } = await admin.storage.from(LOGO_BUCKET).remove([folder + name]);
  if (error) console.error(`[organization-logo] drop: ${error.message}`);
}
