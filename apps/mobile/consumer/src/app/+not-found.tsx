import { Redirect, usePathname } from "expo-router";

const ADD_A_PLACE = /^\/(r\/[^/]+|referrals|me\/(partners|referrals))$/;

/** An address with no page opens Home. app.mesita.ai's old addresses open what
 *  they open on the phone (features/auth/links.ts): /buy the Buy Credits list,
 *  a retired code link Add a place, /me/share Settings, a referral ticket Tickets. */
export default function NotFound() {
  const path = usePathname();
  if (path === "/buy") return <Redirect href="/pay/places?door=prepay" />;
  if (path === "/me/share") return <Redirect href="/me/settings" />;
  if (path === "/tickets/referral") return <Redirect href="/tickets" />;
  return <Redirect href={ADD_A_PLACE.test(path) ? "/place/add" : "/"} />;
}
