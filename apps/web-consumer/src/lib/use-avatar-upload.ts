"use client";

// One tap to a profile photo (MESITA-4888, MESITA-4960): Me's camera and Profile's Change photo
// share it. The picked photo shows at once; Storage and the profile follow, and
// a failure puts the old one back and says why.

import { useCallback, useState } from "react";
import { apiFetchConsumerProfile, apiUpdateConsumerProfile } from "@/lib/api/profile";
import { uploadConsumerAvatar, validateAvatarFile } from "@/lib/avatar-upload";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { toast } from "@/lib/toast";
import { errMsg } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export function useAvatarUpload() {
  const getSupabase = useLazyBrowserSupabase();
  // Its toasts in the guest's language (MESITA-5819).
  const t = useT();
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const pick = useCallback(
    async (file: File | undefined) => {
      if (!file || uploading) return;
      const invalid = validateAvatarFile(file);
      if (invalid) {
        toast(t(`me.photo.${invalid.key}`, invalid.values));
        return;
      }
      const preview = URL.createObjectURL(file);
      setPreviewUrl(preview);
      setUploading(true);
      try {
        const supabase = getSupabase();
        const { data, error } = await supabase.auth.getUser();
        if (error || !data.user) throw new Error(t("me.photo.signInAgain"));
        // MESITA-6174: the upload folder is the member's random avatar_key.
        const profile = await apiFetchConsumerProfile(supabase).catch(() => null);
        const publicUrl = await uploadConsumerAvatar(supabase, profile?.consumer.avatar_key ?? data.user.id, file);
        await apiUpdateConsumerProfile(supabase, { avatar_url: publicUrl });
        toast(t("me.photo.updated"));
      } catch (e) {
        toast.error(errMsg(e, t("me.photo.uploadFailed")));
      } finally {
        setPreviewUrl(null);
        URL.revokeObjectURL(preview);
        setUploading(false);
      }
    },
    [getSupabase, uploading, t],
  );

  return { pick, uploading, previewUrl };
}
