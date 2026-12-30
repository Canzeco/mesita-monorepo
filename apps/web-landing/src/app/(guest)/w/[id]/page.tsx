import type { Metadata } from "next";

import { WalletPlaceView } from "@/components/guest/WalletPlaceView";
import { walletPlaceLink } from "@/lib/app-return";
import { loadPlaceOrLeave, placeCanonicalRef, readPlaceRecordOnce } from "@/lib/load-place";
import { placeHref } from "@/lib/place-route";

// /w/<place id>, THE QR A PLACE PRINTS (MESITA-8190). Mesita Wallet takes the
// address itself when it is installed (lib/app-association.ts); this page is
// for every other phone: the place, its page, and the Wallet by its own link.
// The paper is printed once, so the address holds the place's id, never its
// slug. A place that is gone goes to the Guide, as /place/<id> does.
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const record = await readPlaceRecordOnce((await params).id);
  return {
    title: record?.detail.name ?? "Mesita",
    alternates: { canonical: null },
    robots: { index: false, follow: false },
  };
}

export default async function WalletPlacePage({ params }: Props) {
  const { id } = await params;
  const place = await loadPlaceOrLeave(id);
  const record = await readPlaceRecordOnce(id);
  return (
    <WalletPlaceView
      name={place.name}
      photo={place.profilePhoto ?? place.photos[0] ?? null}
      href={placeHref(record ? placeCanonicalRef(id, record.row) : place.id)}
      walletLink={walletPlaceLink(`/w/${place.id}`)}
    />
  );
}
