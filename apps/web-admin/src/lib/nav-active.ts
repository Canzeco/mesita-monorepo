/** A rail row is active on its own route and on every page under it
 *  ("/credit-lines" for "/credit-lines/x"), never on a sibling that only
 *  shares the prefix ("/credit-lines-badge"). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
