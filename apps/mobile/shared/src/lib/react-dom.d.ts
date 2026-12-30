/** react-dom is a browser's alone and ships no types; the map's twin
 *  (maps.web.tsx) uses this one function of it. */
declare module "react-dom" {
  import type { ReactNode, ReactPortal } from "react";
  export function createPortal(children: ReactNode, into: object): ReactPortal;
}
