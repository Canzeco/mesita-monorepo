// The signed-in account's initials (MESITA-6846), for a face with no photo:
// the first letters of the Google name's first two words, else the email's
// first letter. The phone's twin is `initialsOf` in features/business/access/menu.ts.
export function initialsOf(name: string | null, email: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) return words.slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (email ?? "").trim().charAt(0).toUpperCase() || "?";
}
