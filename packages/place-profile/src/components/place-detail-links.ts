import { Bike, CalendarCheck, Globe, MapPin, MessageCircle } from "lucide-react";

import { Facebook, Instagram } from "./brand-icons";
import {
  CHANNEL_FACEBOOK,
  CHANNEL_GOOGLE,
  CHANNEL_INSTAGRAM,
  CHANNEL_OPENTABLE,
  CHANNEL_UBEREATS_MARK,
  CHANNEL_WHATSAPP,
} from "../lib/channel-icons";


// `logo` is a real brand mark bundled in lib/channel-icons (simple-icons SVG,
// brand colour baked in) so the Channels chips read as the actual apps.
// Channels without an available brand SVG (Website generic) keep their
// neutral lucide `Icon` fallback. X, Threads, Reddit, Resy and DiDi Food
// were dropped (MESITA-4569).
//
// EACH LINK IS THE QUIET GREY CHIP, ONLY ITS MARK IN THE BRAND'S COLOUR
// (Pato, MESITA-3340: "better keep the gray buttons below. too strong
// buttons is an incentive for them to leave the app. keep discrete gray
// buttons, but logos with colors"): `mark` is the brand's colour for the
// logo or glyph, painted through a mask over the monochrome brand SVG; the
// chip itself is MESITA-2636's one grey button again. MESITA-3320's pale
// tints and MESITA-3333's solid brand fills under white are gone. Google
// keeps its four-colour G as the file paints it (`logoAsIs`).
export const CHANNEL_DEFS = [
  { key: "website_url", label: "Website", word: "wordWebsite" as const, Icon: Globe, mark: "text-ds-tint-text" },
  {
    key: "whatsapp_url",
    label: "WhatsApp",
    Icon: MessageCircle,
    logo: CHANNEL_WHATSAPP,
    mark: "text-ds-mark-whatsapp",
  },
  {
    key: "instagram_url",
    label: "Instagram",
    Icon: Instagram,
    logo: CHANNEL_INSTAGRAM,
    mark: "text-ds-mark-instagram",
  },
  {
    key: "facebook_url",
    label: "Facebook",
    Icon: Facebook,
    logo: CHANNEL_FACEBOOK,
    mark: "text-ds-mark-facebook",
  },
] as const;

/** Phone's mark: a call is green, as the phone app is. */
export const PHONE_MARK = "text-ds-positive";

export const RESERVATION_DEFS = [
  {
    key: "opentable_url",
    label: "OpenTable",
    Icon: CalendarCheck,
    logo: CHANNEL_OPENTABLE,
    mark: "text-ds-mark-opentable",
  },
  {
    key: "uber_eats_url",
    // decision: Pato — real Uber Eats Simple Icons mark (green stacked
    // wordmark), not the fake green app-square with "eats" lettering. The
    // label is the brand, not a verb (Pato, MESITA-3151: "say Uber Eats,
    // don't say pedir").
    label: "Uber Eats",
    Icon: Bike,
    logo: CHANNEL_UBEREATS_MARK,
    // Uber Eats green with the Uber Eats mark (Pato, MESITA-3320, MESITA-3333).
    mark: "text-ds-mark-uber-eats",
  },
] as const;

export const REVIEW_DEFS = [
  {
    key: "google_maps_url",
    label: "Google Maps",
    Icon: MapPin,
    // The Google G, not the Maps pin (Pato, MESITA-2927: "use the fucking
    // google logo"), on Google's light grey tile (MESITA-2963).
    logo: CHANNEL_GOOGLE,
    logoAsIs: true,
  },
] as const;

