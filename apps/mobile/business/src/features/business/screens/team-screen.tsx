import { GeneralScreen } from "./general-screen";

/** TEAM (the web's places/[id]/team, MESITA-7554): who runs this place. Until
 *  its own screen lands, the old General page, whose Team card is this page's
 *  heart, stands in under Team's name (MESITA-7581). */
export function TeamScreen({ placeId }: { placeId: string }) {
  return <GeneralScreen placeId={placeId} />;
}
