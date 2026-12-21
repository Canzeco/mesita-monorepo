import { TeamCard } from "@/components/team/TeamCard";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.team"); } };

// One place's team (MESITA-7554, Pato 2026-12-20: "el team de cada place se
// pone a nivel place"): its owner, editors and viewers, and open invites.
// Everyone on it sees it; the owner invites, changes roles and removes. The
// server enforces every rule (business-team-get and its doors).
export default async function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TeamCard placeId={id} table />;
}
