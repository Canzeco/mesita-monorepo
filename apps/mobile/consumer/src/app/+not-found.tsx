import { Redirect, usePathname } from "expo-router";

/** An address with no page opens Home. app.mesita.ai's old /buy opens the Buy
 *  Credits list, as on the phone (features/auth/links.ts). */
export default function NotFound() {
  return <Redirect href={usePathname() === "/buy" ? "/pay/places?door=prepay" : "/"} />;
}
