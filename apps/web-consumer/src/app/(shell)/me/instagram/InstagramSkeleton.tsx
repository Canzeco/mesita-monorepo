import { MeScreen } from "@/components/consumer/me/MeScreen";

/** /me/instagram's fallback. */
export function InstagramSkeleton() {
  return (
    <MeScreen title="Instagram">
      <div className="bg-bone h-56 rounded-2xl" aria-hidden />
      <p role="status" className="sr-only">
        Loading Instagram
      </p>
    </MeScreen>
  );
}
