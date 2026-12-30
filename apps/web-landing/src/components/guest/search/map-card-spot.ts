// WHERE THE SELECTED PLACE'S CARD SITS FROM md (MESITA-8176): under its pin,
// over it when there is no room under, beside it in a short window, and always
// whole inside the clear window. Pure geometry, in the map's own pixels.

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Window = { left: number; top: number; right: number; bottom: number };

/** From the pin's centre to the card: past the photo, and past the bonus that
 *  hangs under it. */
const OVER = 34;
const UNDER = 46;

const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(n, Math.max(low, high)));

export function cardSpot(pin: Point, card: Size, clear: Window) {
  const under = pin.y + UNDER;
  const over = pin.y - OVER - card.height;
  let left = pin.x - card.width / 2;
  let top: number;
  if (under + card.height <= clear.bottom) top = under;
  else if (over >= clear.top) top = over;
  else {
    top = pin.y - card.height / 2;
    const right = pin.x + OVER;
    left =
      right + card.width <= clear.right ? right : pin.x - OVER - card.width;
  }
  return {
    left: Math.round(clamp(left, clear.left, clear.right - card.width)),
    top: Math.round(clamp(top, clear.top, clear.bottom - card.height)),
  };
}
