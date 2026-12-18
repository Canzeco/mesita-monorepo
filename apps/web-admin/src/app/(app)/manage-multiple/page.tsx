import { MultiplePlacesClient } from "./MultiplePlacesClient";

// One list of places and one bar of writes over it (MESITA-7363). `?find=google`
// opens on the Google search: Settings › Places › Creation links there.

export const dynamic = "force-dynamic";

// A run is one server action that waits on every edge function at once
// (MESITA-3085); a 250-place Create must not hit the default timeout.
export const maxDuration = 300;

export default async function ManageMultiplePlacesPage({
  searchParams,
}: {
  searchParams: Promise<{ find?: string | string[] }>;
}) {
  const { find } = await searchParams;
  return <MultiplePlacesClient initialSource={find === "google" || find === "paste" ? find : "mesita"} />;
}
