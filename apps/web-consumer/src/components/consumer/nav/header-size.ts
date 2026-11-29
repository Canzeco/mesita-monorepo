// ONE HEADER HEIGHT (Pato, 2026-11-29, MESITA-5210: "standardize the height
// of the headers. lots of different sizes looks weird" → "standardize headers
// at 56px"). Every top band wears it: Home and Bookings (BrandHeader), Pay
// (PayHeader), every pushed page and slide-over (ScreenHeader), and the place
// screen's PlaceTopBar (h-14 in packages/place-profile). Pay and pushed pages
// were 60px with 44px controls; Home's 56px won. The phone app's twin is
// HEADER_HEIGHT in mobile-consumer components/header.tsx.

/** The band: 56px, 8px over and under a 40px control. */
export const HEADER_BAND_HEIGHT = "h-14";

/** A control inside the band (Back, Tickets, the location box, an action
 *  square): 40px tall. */
export const HEADER_CONTROL_HEIGHT = "h-10";
