// THE SWITCH (MESITA-6431, MESITA-6434). The guest web (Home, Search, a place,
// About, /app) sits behind the server env `GUEST_WEB`: `on` shows it,
// anything else, unset included, keeps mesita.ai exactly as it is today (the
// landing at `/`, the "Open Mesita" page for every old guest address). It is
// switched on in production only at J10 (MESITA-6442); switching it off again
// is the rollback. Read here and nowhere else, on the server only: the
// browser never learns it.
export function guestWebOn(): boolean {
  return process.env.GUEST_WEB === "on";
}
