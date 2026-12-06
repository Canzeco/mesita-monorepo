import { PlanFromProfile } from "./PlanFromProfile";

// /me/plan — the plan you are on, Free or Mesita One (MESITA-2134,
// MESITA-5167). PlanModal reads its own server answer, consumer-plan-get
// (MESITA-3870), not the profile.
export const dynamic = "force-dynamic";

export default function Page() {
  return <PlanFromProfile />;
}
