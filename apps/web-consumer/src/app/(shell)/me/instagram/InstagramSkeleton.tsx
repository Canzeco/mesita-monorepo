import { MeScreen } from "@/components/consumer/me/MeScreen";
import { InstagramSettingsSkeleton } from "@/components/consumer/me/InstagramModal";

/** /me/instagram's fallback. */
export function InstagramSkeleton() {
  return (
    <MeScreen title="Instagram">
      <InstagramSettingsSkeleton />
      <p role="status" className="sr-only">
        Loading Instagram
      </p>
    </MeScreen>
  );
}
