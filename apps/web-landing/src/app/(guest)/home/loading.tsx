import { HomeLoadingFrame } from "@/components/guest/home/HomeLoadingFrame";
import { HOME_FRAME } from "@/components/guest/home/HomeScreen";

// Home's frame while a lens's page loads (MESITA-6436).
export default function HomeLoading() {
  return (
    <div className={HOME_FRAME}>
      <HomeLoadingFrame />
    </div>
  );
}
