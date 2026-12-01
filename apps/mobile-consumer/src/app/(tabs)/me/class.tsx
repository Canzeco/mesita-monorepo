import { Redirect } from "expo-router";

/** Hidden (MESITA-5296, Pato: "THERE IS NO VIP YET"): the web's /me/vip*
 *  redirect to Me; the screens stay parked in features/settings. */
export default function Route() {
  return <Redirect href="/me" />;
}
