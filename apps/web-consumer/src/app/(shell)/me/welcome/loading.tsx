import { WelcomeSkeleton } from "@/components/consumer/me/WelcomePage";

// /me/welcome's fallback: the page's own first frame.
export default function WelcomeLoading() {
  return <WelcomeSkeleton />;
}
