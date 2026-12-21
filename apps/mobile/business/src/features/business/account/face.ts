import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Alert } from "react-native";
import { z } from "zod";

import { useSession } from "@/features/auth";
import { base64ToBytes } from "@/lib/base64";
import { callBusiness } from "@/lib/edge";
import i18n from "@/lib/i18n/config";
import { supabase } from "@/lib/supabase";

// YOUR BUSINESS FACE (web-business lib/person.ts and lib/api/me.ts,
// MESITA-7576; phone MESITA-7584): your own first name, last name and photo
// in Mesita Business, never the guest app's (Pato, 2026-12-20: "the only
// thing shared must be the auth token and nothing else"). business-me-get
// reads them; until one is set, Google's name and picture from the sign-in
// stand in. A new photo is a 512 px square JPEG uploaded to business-avatars
// under your id, then saved through business-me-update, which refuses any
// other URL and has Edition check it; so is a name.

const AVATAR_BUCKET = "business-avatars";
const AVATAR_EDGE = 512;

export type Face = { id: string | null; name: string | null; email: string | null; photo: string | null; firstName: string | null; lastName: string | null };

const str = z.string().nullish().catch(null);
const meRead = z.object({ profile: z.object({ first_name: str, last_name: str, avatar_url: str }).nullish().catch(null) });

async function readFace(signal?: AbortSignal): Promise<Face> {
  const [{ data }, me] = await Promise.all([supabase.auth.getSession(), callBusiness("business-me-get", {}, meRead, { signal }).catch(() => null)]);
  const user = data.session?.user ?? null;
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const text = (k: string) => {
    const v = meta[k];
    return typeof v === "string" && v ? v : null;
  };
  const c = me?.profile ?? null;
  const firstName = c?.first_name?.trim() || null;
  const lastName = c?.last_name?.trim() || null;
  const own = [firstName, lastName].filter(Boolean).join(" ") || null;
  return {
    id: user?.id ?? null,
    name: own ?? text("full_name") ?? text("name"),
    email: user?.email ?? null,
    photo: c?.avatar_url || text("avatar_url") || text("picture"),
    firstName,
    lastName,
  };
}

const faceKey = (guestId: string | null) => ["business", "face", guestId] as const;

export function useFace() {
  const { guestId } = useSession();
  return useQuery({ queryKey: faceKey(guestId), queryFn: ({ signal }) => readFace(signal), enabled: guestId !== null });
}

export function useRereadFace() {
  const { guestId } = useSession();
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: faceKey(guestId) });
}

export async function saveMyName(firstName: string, lastName: string): Promise<void> {
  await callBusiness("business-me-update", { first_name: firstName.trim(), last_name: lastName.trim() }, z.unknown(), { mutation: true });
}

/** The photo picker, from the library, cropped square. null: denied or cancelled. */
export async function pickAvatar(): Promise<ImagePicker.ImagePickerAsset | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert(i18n.t("me.photo.permissionTitle"), i18n.t("me.photo.allowLibrary"));
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0];
}

/** Shrinks, uploads to business-avatars under `userId` and saves it. Throws the reason. */
export async function saveMyPhoto(userId: string, asset: ImagePicker.ImagePickerAsset): Promise<void> {
  const out = await ImageManipulator.manipulateAsync(asset.uri, [{ resize: { width: AVATAR_EDGE, height: AVATAR_EDGE } }], {
    compress: 0.85,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  if (!out.base64) throw new Error("The photo couldn't be prepared.");
  const path = `${userId}/${Date.now()}-${Crypto.randomUUID()}.jpg`;
  const storage = supabase.storage.from(AVATAR_BUCKET);
  const up = await storage.upload(path, base64ToBytes(out.base64), { upsert: false, contentType: "image/jpeg", cacheControl: "31536000" });
  if (up.error) throw new Error(up.error.message);
  const url = storage.getPublicUrl(path).data.publicUrl;
  await callBusiness("business-me-update", { avatar_url: url }, z.unknown(), { mutation: true });
}
