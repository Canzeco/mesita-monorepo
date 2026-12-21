"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CameraIcon } from "@phosphor-icons/react/dist/ssr";
import { authSignOut } from "@/app/auth/actions";
import { ROW_ACTION_CLASS, ROW_PILL_MAIN } from "@/components/place-manage/SettingsRows";
import { Card } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import { saveMyName, saveMyPhoto } from "@/lib/api/me";
import { attempt } from "@/lib/attempt";
import { resizeImageFile } from "@/lib/image-resize";
import { initialsOf } from "@/lib/initials";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";

/** One line of an Account card: 64 px, what it is on the left, at most one
 *  quiet control on the right. */
export const ACCOUNT_LINE = "flex min-h-16 items-center gap-ds-md px-ds-lg py-ds-md text-ds-subhead sm:gap-ds-lg sm:px-ds-2xl";

const AVATAR_BUCKET = "business-avatars";
const FIELD = "border-ds-border bg-ds-paper focus-visible:ring-ds-tint h-12 w-full rounded-ds-md border px-ds-lg text-ds-body outline-none focus-visible:ring-2";

export type AccountPerson = {
  id: string | null;
  name: string | null;
  email: string | null;
  photo: string | null;
  firstName: string | null;
  lastName: string | null;
};

// The Account page's first card (Pato, 2026-12-20, MESITA-7562: "guests must
// be able to change profile photo"; design https://claude.ai/artifact/RCit7pLLbL62Ta1BbDrUww).
// You, big: your photo (your initials until you set one) with a camera
// button that changes it, your name over the email and "Google account",
// then Edit and Sign out. Edit opens First name and Last name with Cancel and
// Save. The photo and the name are Business's own, never the guest app's
// (MESITA-7576): a new photo is shrunk to a 512px square, uploaded to
// business-avatars under your id, then saved through business-me-update,
// which has Edition check it; so is a name.
// It was initials only, never a photo (MESITA-7453, MESITA-7471).
export function AccountCard({ person }: { person: AccountPerson }) {
  const t = useT();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [first, setFirst] = useState(person.firstName ?? "");
  const [last, setLast] = useState(person.lastName ?? "");
  const [busy, setBusy] = useState<null | "photo" | "name">(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const who = person.name ?? person.email ?? t("account.signedIn");
  const photo = preview ?? person.photo;

  async function changePhoto(picked: File) {
    if (!person.id || busy) return;
    setError(null);
    setBusy("photo");
    setPreview(URL.createObjectURL(picked));
    try {
      const small = await resizeImageFile(picked, { maxEdge: 512, square: true });
      const ext = small.type === "image/png" ? "png" : small.type === "image/webp" ? "webp" : "jpg";
      const path = `${person.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
      const storage = browserSupabase().storage.from(AVATAR_BUCKET);
      const up = await storage.upload(path, small, { upsert: false, contentType: small.type || "image/jpeg", cacheControl: "31536000" });
      if (up.error) throw new Error(up.error.message);
      const saved = await attempt(saveMyPhoto(storage.getPublicUrl(path).data.publicUrl));
      if (!saved.ok) throw new Error(saved.error);
      router.refresh();
    } catch (e) {
      setPreview(null);
      setError(t("account.photoFailed", { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  }

  async function saveName() {
    if (busy || !first.trim()) return;
    setError(null);
    setBusy("name");
    const r = await attempt(saveMyName(first, last));
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setEditing(false);
    router.refresh();
  }

  return (
    <Card className="flex flex-wrap items-center gap-ds-2xl p-ds-2xl sm:p-ds-3xl">
      <h2 className="sr-only">{t("tabs.label.yourAccount")}</h2>
      <div className="relative shrink-0">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className={cn("size-28 rounded-ds-full object-cover", busy === "photo" && "opacity-ds-pressed")} />
        ) : (
          <span aria-hidden className="bg-ds-ink text-ds-on-dark text-ds-large-title grid size-28 place-items-center rounded-ds-full font-bold">
            {initialsOf(person.name, person.email)}
          </span>
        )}
        <button
          type="button"
          onClick={() => file.current?.click()}
          disabled={!person.id || busy !== null}
          aria-label={t("account.photoChange")}
          title={t("account.photoChange")}
          className="bg-ds-ink text-ds-on-dark ring-ds-paper absolute -right-0.5 -bottom-0.5 grid size-10 place-items-center rounded-ds-full ring-2 disabled:opacity-ds-disabled"
        >
          <CameraIcon size={18} weight="bold" aria-hidden />
        </button>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void changePhoto(f);
          }}
        />
      </div>

      <div className="min-w-0 flex-[1_1_16rem]">
        {editing ? (
          <div className="grid max-w-xl gap-ds-md sm:grid-cols-2">
            <label className="block">
              <span className="text-ds-muted mb-ds-sm block text-ds-footnote font-semibold">{t("account.firstName")}</span>
              <input value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="given-name" className={FIELD} autoFocus />
            </label>
            <label className="block">
              <span className="text-ds-muted mb-ds-sm block text-ds-footnote font-semibold">{t("account.lastName")}</span>
              <input value={last} onChange={(e) => setLast(e.target.value)} autoComplete="family-name" className={FIELD} />
            </label>
          </div>
        ) : (
          <>
            <p className="text-ds-title-1 font-bold break-words">{who}</p>
            <p className="text-ds-muted mt-ds-xs text-ds-body break-all">
              {person.name && person.email ? `${person.email} · ` : null}
              {t("tabs.label.googleAccount")}
            </p>
          </>
        )}
        <p className="text-ds-muted mt-ds-md text-ds-subhead">{t(editing ? "account.checksNote" : "account.faceAbout")}</p>
        {error ? (
          <p role="alert" className="text-ds-danger mt-ds-sm text-ds-subhead">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-ds-md">
        {editing ? (
          <>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setFirst(person.firstName ?? "");
                setLast(person.lastName ?? "");
                setError(null);
              }}
              className={ROW_ACTION_CLASS}
            >
              {t("common.label.cancel")}
            </button>
            <button type="button" onClick={() => void saveName()} disabled={busy !== null || !first.trim()} className={cn(ROW_PILL_MAIN, "h-11 px-5 disabled:opacity-50")}>
              {busy === "name" ? t("account.saving") : t("account.save")}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setEditing(true)} className={ROW_ACTION_CLASS}>
              {t("account.edit")}
            </button>
            <form action={authSignOut}>
              <button type="submit" className={ROW_ACTION_CLASS}>
                {t("tabs.label.signOut")}
              </button>
            </form>
          </>
        )}
      </div>
    </Card>
  );
}
