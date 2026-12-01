"use client";

import { useRef, useState } from "react";
import { SexFace } from "./SexFace";
import { InstagramStatusMark } from "./InstagramStatusMark";
import type { ReactNode } from "react";
import { PushLink } from "@/components/consumer/nav/PushLink";
import { Camera, Crown, Loader2, User } from "lucide-react";
import { isBlankPersonIcon } from "@/lib/blank-avatar";
import { ALLOWED_AVATAR_ACCEPT } from "@/lib/avatar-upload";
import { Instagram } from "@/components/shared/instagram-icon";
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";
import { INSTAGRAM_ICON_GRADIENT_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import {
  IDENTITY_CARD_CLASS,
  IDENTITY_INSTAGRAM_CLASS,
  IDENTITY_LINES_CLASS,
  IDENTITY_NAME_CLASS,
  IDENTITY_PHOTO_CLASS,
  IDENTITY_RING_CLASS,
} from "./identity-card-layout";

// ONE IDENTITY CARD (Pato, MESITA-2547: "that card at the top is the card.
// the card must display all public info from instagram to profile picture
// to name"). Me's header draws it for the guest (Instagram is a door there);
// Social's person card draws it for a member (Instagram is a fact: the full
// handle, MESITA-2590, or "die***" until the viewer shows their own,
// MESITA-2594). Never the phone: it is private and
// lives in Settings.
//
// PHOTO AT THE LEFT, NAME OVER INSTAGRAM AT ITS RIGHT (Pato, MESITA-4308:
// "profile-photo, name / profile-photo, instagram"):
//
//   (60px photo)  Diego                          20px bold (MESITA-4313)
//                 ◎ @diego · ~1.2K followers
//
// PLAIN TEXT, NO OUTLINES (design review D1): Instagram's own profile
// header. Before, each fact was a 36px outlined pill under a centred photo
// (MESITA-2596 … MESITA-4306). The name is the Me tiles' text-sm bold, no new
// size (D2); Instagram is text-sm in muted ink after its badge. Each line
// truncates.
//
// NO CLASS (MESITA-4306, Pato: "LETS REMOVE THE CLASS") and no Plan
// (MESITA-3830). No chevrons (MESITA-2604): a door on Me is still a link,
// it just does not draw an arrow.
//
// THE GEOMETRY IS identity-card-layout.ts's, which Me's loading skeleton
// reads too (MESITA-2701).

/** A line's tap area grows to the 44px floor without growing it visually
 *  (MESITA-1688): the name is 28px and the Instagram line 20px with 4px
 *  between, centred in the 63px ring (5.5px spare each side), and the card
 *  adds 16px of padding (MESITA-4313). So the name's area reaches up to the
 *  card's top edge and the Instagram line's down to its bottom, each meeting
 *  the other at the gap: Instagram 21.5 + 20 + 2 = 43.5px, name 49.5px. */
const NAME_TAP_CLASS =
  "after:absolute after:inset-x-0 after:-top-[21.5px] after:-bottom-0.5 after:content-['']";
const INSTAGRAM_TAP_CLASS =
  "after:absolute after:inset-x-0 after:-top-0.5 after:-bottom-[22px] after:content-['']";

/** A door's hover: the line dims, no box to fill. */
const DOOR_HOVER_CLASS = "transition-opacity hover:opacity-70";

export type IdentityInstagram = {
  /** Me: "@handle · ~25K followers" or "Connect Instagram"
   *  (MESITA-2606, MESITA-2696); Social: "@per*** · ~1.2K followers"
   *  or "No Instagram" (MESITA-2594, MESITA-2696). */
  label: string;
  /** False draws the plain ink glyph, no gradient: colour means connected
   *  (MESITA-2696). Default true. */
  connected?: boolean;
  /** A door (Me) when set; a plain fact (Social) when not. */
  href?: string;
  /** MESITA-5296: with a handle, Verified (black ✓) or Not verified
   *  (black ✕, MESITA-5330); absent = no handle, no mark. */
  verified?: boolean;
};

function InstagramBadge({ connected = true }: { connected?: boolean }) {
  if (!connected)
    return (
      <Instagram className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
    );
  return (
    <span
      className={cn(
        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
        INSTAGRAM_ICON_GRADIENT_CLASS,
      )}
      aria-hidden
    >
      <Instagram className="h-3 w-3 text-white" aria-hidden />
    </span>
  );
}

/** The name line: a link on Me (opens Me › Profile), a fact on Social. */
function NameLine({ name, href }: { name: string; href?: string }) {
  const body = <span className="truncate">{name}</span>;
  return href ? (
    <PushLink
      href={href}
      aria-label={`Profile: ${name}`}
      className={cn(IDENTITY_NAME_CLASS, NAME_TAP_CLASS, DOOR_HOVER_CLASS)}
      data-identity-name
    >
      {body}
    </PushLink>
  ) : (
    <span className={IDENTITY_NAME_CLASS} data-identity-name>
      {body}
    </span>
  );
}

/** The Instagram line: a link on Me (opens /me/instagram), a fact on
 *  Social. */
function InstagramLine({ instagram }: { instagram: IdentityInstagram }) {
  return instagram.href ? (
    <PushLink
      href={instagram.href}
      // The logo says Instagram on screen (MESITA-3067); say it aloud.
      aria-label={
        instagram.label.startsWith("@")
          ? `Instagram: ${instagram.label}`
          : instagram.label
      }
      className={cn(
        IDENTITY_INSTAGRAM_CLASS,
        INSTAGRAM_TAP_CLASS,
        DOOR_HOVER_CLASS,
      )}
      data-identity-instagram
    >
      <InstagramBadge connected={instagram.connected} />
      <span className="truncate">{instagram.label}</span>
      {instagram.verified != null && <InstagramStatusMark verified={instagram.verified} />}
    </PushLink>
  ) : (
    <span className={IDENTITY_INSTAGRAM_CLASS} data-identity-instagram>
      <InstagramBadge connected={instagram.connected} />
      <span className="sr-only">Instagram:</span>
      <span className="truncate">{instagram.label}</span>
      {instagram.verified != null && <InstagramStatusMark verified={instagram.verified} />}
    </span>
  );
}

export function IdentityCard({
  name,
  avatarUrl,
  instagram,
  nameHref,
}: {
  name: string;
  avatarUrl: string | null;
  instagram: IdentityInstagram | null;
  /** Me only: the name line opens Me › Profile. */
  nameHref?: string;
}) {
  return (
    <div className={IDENTITY_CARD_CLASS} data-identity-card>
      <span className={IDENTITY_RING_CLASS} aria-hidden>
        <span className={cn("bg-muted", IDENTITY_PHOTO_CLASS)}>
          {avatarUrl ? (
            <SizedImg
              src={avatarUrl}
              size="thumb"
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <DefaultAvatar className="h-full w-full" />
          )}
        </span>
      </span>

      <div className={IDENTITY_LINES_CLASS} data-identity-lines>
        <NameLine name={name} href={nameHref} />
        {instagram && <InstagramLine instagram={instagram} />}
      </div>
    </div>
  );
}

// ─── Me's header in modules (Pato, 2026-11-18, MESITA-4335: "put name and
// instagram inside a box with thin borders, and keep a super clean modular
// design on the header"; picked B of three mocks). Row one: the photo, then
// a 1px box with a small "Name" over the name (opens Me › Profile). Row two:
// a full-width 1px box, the Instagram badge and @handle on the left, the
// followers on the right (opens Me › Instagram; "Connect Instagram" when
// there is none). Social's member card keeps IdentityCard above.

/** Me's header pill (MESITA-4543): full width, 48px, a 1px hairline,
 *  fully rounded, the content centred in ink. */
export const IDENTITY_PILL_CLASS =
  "border-border bg-card text-foreground hover:bg-muted/60 flex h-10 w-full min-w-0 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold transition";

export function IdentityModules({
  name,
  avatarUrl,
  nameHref,
  guestClass,
  addPhoto,
  instagram,
}: {
  name: string;
  avatarUrl: string | null;
  nameHref: string;
  /** The guest's own Instagram under the name (MESITA-5223). Absent: none. */
  instagram?: IdentityInstagram;
  /** The Class badge beside the name. Absent: the name alone. */
  guestClass?: "vip" | "regular";
  /** No photo yet: the circle is the picker (MESITA-4888). `previewUrl` is the
   *  picked photo while it uploads. */
  addPhoto?: {
    pick: (file: File | undefined) => void;
    uploading: boolean;
    previewUrl: string | null;
  };
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  // A stored copy of Instagram's grey person is no photo (MESITA-5003). The
  // URL is set, so the camera used to stay hidden. Once that image loads,
  // this header uses the same picker as an empty photo.
  const [blankUrl, setBlankUrl] = useState<string | null>(null);
  const blank = !!avatarUrl && blankUrl === avatarUrl;
  const adding =
    addPhoto && (!avatarUrl || blank || addPhoto.uploading) ? addPhoto : null;
  // The photo, then the name with its Class, then Instagram (MESITA-5223:
  // "instagram in the header too, below name"; none under MESITA-4863).
  return (
    <div
      className="flex w-full min-w-0 flex-col items-center gap-3 text-center"
      data-identity-card
    >
      {/* THE PHOTO IS A DOOR TOO (Pato, 2026-11-22, MESITA-4659: "if i click
          profile photo redirect me to profile subpage"): it opens the same
          Profile page as the name pill; the 72px photo is past the 44px floor. */}
      {adding ? (
        // NO PHOTO: THE CAMERA IS THE SHORTCUT (Pato, 2026-11-25, MESITA-4960:
        // "if no pp, in header too in me add the little photo icon"). The same
        // black camera Profile uses. One tap opens the picker. The green +
        // (MESITA-4888) is gone. Pato, 2026-11-28, MESITA-5147: "if no profile
        // photo, add the photo there on the header for people to actually post
        // their photo quick". Profile's own hook (useAvatarUpload) does the
        // upload and its errors; a saved photo lands in the profile cache, so
        // the circle turns into the photo and the camera leaves. Only Me's own
        // header passes `addPhoto`; Social's PersonModules never does.
        <>
          <input
            ref={fileInput}
            type="file"
            accept={ALLOWED_AVATAR_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              adding.pick(file);
            }}
          />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={adding.uploading}
            aria-label={
              adding.uploading ? "Adding your photo" : "Add a profile photo"
            }
            className={cn(
              IDENTITY_RING_CLASS,
              "relative block",
              DOOR_HOVER_CLASS,
            )}
            data-identity-add-photo
          >
            <span className="bg-muted relative block h-[72px] w-[72px] overflow-hidden rounded-full">
              {adding.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={adding.previewUrl}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <DefaultAvatar className="h-full w-full" />
              )}
              {adding.uploading ? (
                <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                  <Loader2
                    className="h-5 w-5 animate-spin text-white motion-reduce:animate-none"
                    strokeWidth={2.75}
                  />
                </span>
              ) : null}
            </span>
            <span
              aria-hidden
              className="bg-foreground text-paper ring-background absolute right-0 bottom-0 flex h-8 w-8 items-center justify-center rounded-full ring-4"
            >
              <Camera className="h-4 w-4" />
            </span>
          </button>
        </>
      ) : (
        <PushLink
          href={nameHref}
          aria-label="Profile"
          className={cn(IDENTITY_RING_CLASS, "block", DOOR_HOVER_CLASS)}
          data-identity-photo
        >
          <span className="bg-muted relative block h-[72px] w-[72px] overflow-hidden rounded-full">
            {avatarUrl ? (
              <SizedImg
                src={avatarUrl}
                size="thumb"
                alt=""
                // CORS, SO THE BLANK CHECK CAN READ THE PIXELS (MESITA-5235):
                // without it the canvas is tainted, getImageData throws, and a
                // stored grey person counted as a real photo, so the camera
                // never showed. Avatars live in our bucket, which allows *.
                crossOrigin="anonymous"
                className="h-full w-full object-cover"
                onLoad={(e) => {
                  if (isBlankPersonIcon(e.currentTarget))
                    setBlankUrl(avatarUrl);
                }}
                // A PHOTO THAT DOESN'T LOAD IS NO PHOTO (MESITA-5147): a stored
                // copy can be gone (storage 404), and the grey stand-in then hid
                // the camera. Treat it like the blank icon: show the picker.
                // The first error only drops the resized copy (SizedImg falls
                // back to the original); count it once the original fails.
                onError={(e) => {
                  if (e.currentTarget.getAttribute("src") === avatarUrl)
                    setBlankUrl(avatarUrl);
                }}
              />
            ) : (
              <DefaultAvatar className="h-full w-full" />
            )}
          </span>
        </PushLink>
      )}
      <span className="flex w-full min-w-0 flex-col gap-2">
        {/* ONE BOX, THE CLASS A BADGE IN IT (Pato, 2026-11-24, MESITA-4864:
            "in the same text box, because having two boxes there just seems
            weird"): opens Profile; Class keeps its tile on the grid. */}
        <PushLink
          href={nameHref}
          aria-label={`Profile: ${name}${guestClass ? `, ${guestClass === "vip" ? "VIP" : "Regular"} Class` : ""}`}
          className={IDENTITY_PILL_CLASS}
          data-identity-name
        >
          <span className="truncate">{name}</span>
          {guestClass ? (
            <span
              className={cn(
                "flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                guestClass === "vip"
                  ? "bg-foreground text-background"
                  : "bg-muted text-muted-foreground",
              )}
              data-identity-class={guestClass}
            >
              {guestClass === "vip" ? (
                <Crown className="h-3 w-3" strokeWidth={2.5} aria-hidden />
              ) : null}
              {guestClass === "vip" ? "VIP" : "Regular"}
            </span>
          ) : null}
        </PushLink>
        {/* INSTAGRAM IN A BOX LIKE THE NAME (Pato, 2026-11-29, MESITA-5235:
            "instagram must be in a box similar to name … same size"): the
            name pill's own class, the badge then the handle. */}
        {instagram && instagram.href ? (
          <PushLink
            href={instagram.href}
            aria-label={instagram.label.startsWith("@") ? `Instagram: ${instagram.label}` : instagram.label}
            className={IDENTITY_PILL_CLASS}
            data-identity-instagram
          >
            <InstagramBadge connected={instagram.connected} />
            <span className="truncate">{instagram.label}</span>
            {instagram.verified != null && <InstagramStatusMark verified={instagram.verified} size="md" />}
          </PushLink>
        ) : instagram ? (
          <InstagramLine instagram={instagram} />
        ) : null}
      </span>
    </div>
  );
}

/** ANOTHER GUEST'S HEADER, THE ME CARD'S FORMAT (Pato, 2026-11-22,
 *  MESITA-4695: "same format"): the photo, the first name full width. No Class or Plan since MESITA-4709, as on Me's header.
 *  Nothing here is a link but what the caller passes. */
export function PersonModules({
  name,
  avatarUrl,
  sex,
  age,
  instagram,
}: {
  name: string;
  avatarUrl: string | null;
  /** A Public member's face (MESITA-4854). */
  sex?: string | null;
  age?: number | null;
  /** The Instagram pill for a member who shows theirs (MESITA-5222). */
  instagram?: ReactNode;
}) {
  const still = "hover:bg-card";
  return (
    <div
      className="flex w-full min-w-0 flex-col items-center gap-3 text-center"
      data-identity-card
      data-person-modules
    >
      <span className={cn(IDENTITY_RING_CLASS, "block")} aria-hidden>
        <span className="bg-muted relative block h-[72px] w-[72px] overflow-hidden rounded-full">
          {avatarUrl ? (
            <SizedImg
              src={avatarUrl}
              size="thumb"
              alt=""
              className="h-full w-full object-cover"
            />
          ) : age != null ? (
            <SexFace sex={sex} age={age} className="h-full w-full text-2xl" />
          ) : (
            <DefaultAvatar className="h-full w-full" />
          )}
        </span>
      </span>
      <span className="flex w-full min-w-0 flex-col gap-2">
        <span className={cn(IDENTITY_PILL_CLASS, still)} data-identity-name>
          <User className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
          <span className="truncate">{name}</span>
        </span>
        {instagram ? <span className="min-w-0">{instagram}</span> : null}
      </span>
    </div>
  );
}

/** INSTAGRAM IS BACK FOR SOCIAL (Pato, 2026-11-29, MESITA-5222: "Include
 *  Instagram again. just for the social discovery"): the person card's pill,
 *  the handle as a link to the member's Instagram. Only for a member who
 *  chose Public + Instagram; nothing for anyone else. */
export function PersonInstagramPill({
  handle,
  verified,
  onOpen,
}: {
  handle: string;
  /** MESITA-5296: Verified (black ✓) or Not verified (black ✕, MESITA-5330). */
  verified: boolean;
  /** Counts the tap (social_open_instagram). */
  onOpen?: () => void;
}) {
  return (
    <a
      href={`https://www.instagram.com/${encodeURIComponent(handle)}/`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onOpen}
      className={IDENTITY_PILL_CLASS}
      aria-label={`Instagram: @${handle}, ${verified ? "Verified" : "Not verified"}`}
      data-identity-instagram
    >
      <InstagramBadge connected />
      <span className="truncate">@{handle}</span>
      <InstagramStatusMark verified={verified} size="md" />
    </a>
  );
}
