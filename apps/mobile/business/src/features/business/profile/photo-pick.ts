import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Alert } from "react-native";

import { base64ToBytes } from "@/lib/base64";
import i18n from "@/lib/i18n/config";

import type { BusinessT } from "../access/words";

// The phone's side of the web's file input + resizeImageFile (PhotosCard,
// ProfilePictureCard): the system photo picker, each photo shrunk to a 2048
// long edge as a JPEG, refused over the web's 3.8 MB send cap.

const MAX_EDGE = 2048;
const MAX_SEND_BYTES = 3.8 * 1024 * 1024;

export type Picked = { ok: true; jpeg: Uint8Array } | { ok: false; error: string };

/** Up to `limit` photos from the library; [] when cancelled or denied. */
export async function pickPhotos(limit: number): Promise<ImagePicker.ImagePickerAsset[]> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert(i18n.t("me.photo.permissionTitle"), i18n.t("me.photo.allowLibrary"));
    return [];
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: limit > 1,
    selectionLimit: Math.max(1, limit),
    quality: 1,
  });
  return result.canceled ? [] : result.assets;
}

/** One picked photo as the JPEG the upload sends, or the web's sentence. */
export async function shrinkPhoto(asset: ImagePicker.ImagePickerAsset, t: BusinessT): Promise<Picked> {
  try {
    const wide = (asset.width || 0) >= (asset.height || 0);
    const long = Math.max(asset.width || 0, asset.height || 0);
    const resize = long > MAX_EDGE ? [{ resize: wide ? { width: MAX_EDGE } : { height: MAX_EDGE } }] : [];
    const out = await ImageManipulator.manipulateAsync(asset.uri, resize, { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG, base64: true });
    if (!out.base64) return { ok: false, error: t("profile.photoFailed") };
    const jpeg = base64ToBytes(out.base64);
    if (jpeg.byteLength > MAX_SEND_BYTES) return { ok: false, error: t("profile.photoTooLarge") };
    return { ok: true, jpeg };
  } catch {
    return { ok: false, error: t("profile.photoFailed") };
  }
}
