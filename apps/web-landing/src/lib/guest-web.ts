// THE SWITCH (MESITA-6431, MESITA-6434). The guest web (Discover, a place,
// Add, the Consumers and Businesses pages, the shared links) sits behind the
// server env `GUEST_WEB`: `on` shows it, anything else, unset included,
// hides it (the proxy answers every guest address with the "Open Mesita"
// page and `/` with a 404). It is on in production; switching it off is the
// rollback. Read here and nowhere else, on the server only: the browser
// never learns it.
export function guestWebOn(): boolean {
  return process.env.GUEST_WEB === "on";
}
