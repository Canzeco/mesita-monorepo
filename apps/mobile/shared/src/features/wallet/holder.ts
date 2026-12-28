import { useMyProfile } from "@/features/auth";

/** The guest's name on a card, as they wrote it; null before it is known. */
export function useCardHolder(): string | null {
  const profile = useMyProfile().data;
  return profile?.fullName?.trim() || [profile?.firstName, profile?.lastName].map((part) => part?.trim()).filter(Boolean).join(" ") || null;
}
