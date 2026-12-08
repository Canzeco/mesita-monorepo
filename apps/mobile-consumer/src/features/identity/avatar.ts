import * as Crypto from "expo-crypto";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useState } from "react";
import { Alert } from "react-native";

import { setMyProfile, useSession } from "@/features/auth";
import { supabase } from "@/lib/supabase";
import { report } from "@/lib/report";

import { saveAvatar } from "./api";
import i18n from "@/lib/i18n/config";

// One tap to a profile photo (MESITA-5382, the web's MESITA-4888/4960): the
// Me hub's avatar opens the native picker, uploads to the same Storage
// bucket the web writes (consumer-avatars), then patches avatar_url through
// consumer-profile-update — the EF itself refuses any URL that isn't a
// public object this account just uploaded (update-profile-fields.ts).
// Ported from the deleted web guest app's avatar-upload, use-avatar-upload and image-resize (MESITA-6289).

const AVATAR_BUCKET = "consumer-avatars";
const AVATAR_EDGE = 512;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** React Native has no `atob`; this is the one place that needs it (the
 *  resized photo's bytes, read back out of expo-image-manipulator's base64). */
function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, "");
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = BASE64.indexOf(clean[i]);
    const e2 = BASE64.indexOf(clean[i + 1]);
    const e3 = clean[i + 2] === undefined ? -1 : BASE64.indexOf(clean[i + 2]);
    const e4 = clean[i + 3] === undefined ? -1 : BASE64.indexOf(clean[i + 3]);
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (e3 >= 0) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (e4 >= 0) bytes[p++] = ((e3 & 3) << 6) | e4;
  }
  return bytes.subarray(0, p);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Asks for the right permission, then opens that picker. null: denied or cancelled. */
async function pick(source: "camera" | "library"): Promise<ImagePicker.ImagePickerAsset | null> {
  const permission =
    source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert(
      i18n.t("me.photo.permissionTitle"),
      source === "camera" ? i18n.t("me.photo.allowCamera") : i18n.t("me.photo.allowLibrary"),
    );
    return null;
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.9,
  };
  const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0];
}

/** Take Photo / Choose Photo / Cancel — the native picker's entry point. */
function pickSource(): Promise<"camera" | "library" | null> {
  return new Promise((resolve) => {
    Alert.alert(i18n.t("me.photoSource"), undefined, [
      { text: "Take Photo", onPress: () => resolve("camera") },
      { text: "Choose Photo", onPress: () => resolve("library") },
      { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
    ]);
  });
}

/** Shrinks to a 512px square JPEG (the web's image-resize.ts), matching the
 *  consumer-avatars bucket's own cap (supabase/migrations/…consumer_avatars_bucket.sql). */
async function shrink(asset: ImagePicker.ImagePickerAsset): Promise<{ bytes: Uint8Array; ext: "jpg" }> {
  const result = await ImageManipulator.manipulateAsync(
    asset.uri,
    [{ resize: { width: AVATAR_EDGE, height: AVATAR_EDGE } }],
    { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG, base64: true },
  );
  if (!result.base64) throw new Error(i18n.t("me.photo.prepareFailed"));
  const bytes = base64ToBytes(result.base64);
  if (bytes.byteLength > MAX_AVATAR_BYTES) {
    throw new Error(i18n.t("me.photo.tooLarge", { size: formatBytes(bytes.byteLength), max: formatBytes(MAX_AVATAR_BYTES) }));
  }
  return { bytes, ext: "jpg" };
}

/** Upload a shrunk avatar and return its public URL. */
async function uploadAvatar(userId: string, shrunk: { bytes: Uint8Array; ext: "jpg" }): Promise<string> {
  const path = `${userId}/${Date.now()}-${Crypto.randomUUID()}.${shrunk.ext}`;
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, shrunk.bytes, {
    upsert: false,
    contentType: "image/jpeg",
    cacheControl: "31536000",
  });
  if (error) throw new Error(i18n.t("me.photo.uploadFailedWith", { reason: error.message }));
  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  if (!data?.publicUrl) throw new Error(i18n.t("me.photo.urlFailed"));
  return data.publicUrl;
}

/** Me hub's avatar (MESITA-5382): one tap opens the native picker, the photo
 *  shows at once, and Storage + the profile follow — a failure puts the old
 *  one back and says why, same as the web's useAvatarUpload. */
export function useAvatarUpload() {
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // The guest's id from the device's own session, with no network: the
  // upload itself carries the token, and Storage judges it.
  const { guestId } = useSession();

  const open = useCallback(async () => {
    if (uploading) return;
    if (!guestId) {
      Alert.alert(i18n.t("me.photo.signInAgain"));
      return;
    }
    // Everything after the guards, the pickers too, ends here: a failure is
    // reported and said, never an unhandled rejection.
    try {
      const source = await pickSource();
      if (!source) return;
      const asset = await pick(source);
      if (!asset) return;
      setPreviewUrl(asset.uri);
      setUploading(true);
      const shrunk = await shrink(asset);
      const publicUrl = await uploadAvatar(guestId, shrunk);
      setMyProfile(await saveAvatar(publicUrl));
    } catch (err) {
      report(err, { fn: "avatar_upload" });
      Alert.alert(err instanceof Error ? err.message : i18n.t("me.photo.uploadFailed"));
    } finally {
      setPreviewUrl(null);
      setUploading(false);
    }
  }, [uploading, guestId]);

  return { open, uploading, previewUrl };
}
