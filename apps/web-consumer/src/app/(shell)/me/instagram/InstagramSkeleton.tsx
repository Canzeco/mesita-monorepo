import { MeScreen } from "@/components/consumer/me/MeScreen";

/** /me/instagram's fallback. */
export function InstagramSkeleton() {
  return (
    <MeScreen title="Instagram">
      <div className="bg-muted h-56 animate-pulse rounded-2xl" aria-hidden />
      <p role="status" className="sr-only">
        Loading Instagram
      </p>
    </MeScreen>
  );
}
