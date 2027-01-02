// A guest's face on a Business list (MESITA-4554, Pato: "more friendly
// profile picture"): the photo, or the default avatar. Only a signed-out view
// comes without a photo (MESITA-4690).
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";

export type GuestFace = { avatar_url: string | null } | null;

export function GuestAvatar({ face, size = 40 }: { face: GuestFace; size?: number }) {
  const px = `${size}px`;
  return (
    <span className="block shrink-0" style={{ width: px, height: px }}>
      {face?.avatar_url ? (
        <SizedImg src={face.avatar_url} size="thumb" alt="" className="bg-muted h-full w-full rounded-full object-cover" />
      ) : (
        <span aria-hidden className="bg-muted block h-full w-full overflow-hidden rounded-full">
          <DefaultAvatar className="h-full w-full" />
        </span>
      )}
    </span>
  );
}
