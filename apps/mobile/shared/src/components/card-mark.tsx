import Svg, { Circle, Path, Rect } from "react-native-svg";

import { Icon } from "@/components/icon";
import { colors } from "@/theme";

const VISA =
  "M9.112 8.262L5.97 15.758H3.92L2.374 9.775c-.094-.368-.175-.503-.461-.658C1.447 8.864.677 8.627 0 8.479l.046-.217h3.3a.904.904 0 01.894.764l.817 4.338 2.018-5.102zm8.033 5.049c.008-1.979-2.736-2.088-2.717-2.972.006-.269.262-.555.822-.628a3.66 3.66 0 011.913.336l.34-1.59a5.207 5.207 0 00-1.814-.333c-1.917 0-3.266 1.02-3.278 2.479-.012 1.079.963 1.68 1.698 2.04.756.367 1.01.603 1.006.931-.005.504-.602.725-1.16.734-.975.015-1.54-.263-1.992-.473l-.351 1.642c.453.208 1.289.39 2.156.398 2.037 0 3.37-1.006 3.377-2.564m5.061 2.447H24l-1.565-7.496h-1.656a.883.883 0 00-.826.55l-2.909 6.946h2.036l.405-1.12h2.488zm-2.163-2.656l1.02-2.815.588 2.815zm-8.16-4.84l-1.603 7.496H8.34l1.605-7.496z";

/** What pays, as its own mark (MESITA-7134): the card's network, Apple Pay or
 *  Google Pay; any other card, or none saved, is the plain card icon.
 *  Decorative: the control around it is labelled. */
export function CardMark({ of }: { of: "apple_pay" | "google_pay" | { brand: string } | null }) {
  if (of === "apple_pay") return <Icon strokeWidth={2} name="apple" size={18} />;
  if (of === "google_pay") return <Icon strokeWidth={2} name="google" size={18} />;
  const brand = of?.brand.toLowerCase();
  if (brand === "visa") {
    return (
      <Svg width={30} height={10} viewBox="0 8 24 8" accessible={false}>
        <Path d={VISA} fill={colors.visa} />
      </Svg>
    );
  }
  if (brand === "mastercard") {
    return (
      <Svg width={27} height={17} viewBox="0 0 27 17" accessible={false}>
        <Circle cx={8.5} cy={8.5} r={8.5} fill={colors.mastercardRed} />
        <Circle cx={18.5} cy={8.5} r={8.5} fill={colors.mastercardYellow} />
        <Path d="M13.5 1.63a8.5 8.5 0 0 1 0 13.74a8.5 8.5 0 0 1 0-13.74Z" fill={colors.mastercardOrange} />
      </Svg>
    );
  }
  if (brand === "amex" || brand === "american_express") {
    return (
      <Svg width={34} height={20} viewBox="0 0 34 20" accessible={false}>
        <Rect width={34} height={20} rx={3} fill={colors.amex} />
        <Path
          d="M4 13.5 6.5 6.5 9 13.5M4.9 11.2h3.2M11 13.5v-7l3 4.2 3-4.2v7M24 6.5h-4.5v7H24M19.5 10h4M25.8 6.5l4.7 7M30.5 6.5l-4.7 7"
          fill="none"
          stroke={colors.onInk}
          strokeWidth={1.5}
        />
      </Svg>
    );
  }
  return <Icon strokeWidth={2} name="card" size={18} />;
}
