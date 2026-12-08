import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { useSession } from "@/features/auth";
import { callEdge } from "@/lib/edge";
import { supabase } from "@/lib/supabase";

export async function deleteAccount(): Promise<void> {
  await callEdge("consumer-account-delete", {}, z.object({}), { mutation: true });
}

/** How a guest with no phone signs in (the web's PhoneRow, MESITA-3777;
 *  ported MESITA-6292): Google or an email code, with that address, read
 *  from the session on this phone (no network). Null without an email. */
export type SignInAccount = { email: string; via: "Google" | "Email" };

export function useSignInAccount(enabled: boolean): SignInAccount | null {
  const { guestId } = useSession();
  const q = useQuery({
    queryKey: ["sign-in-account", guestId],
    queryFn: async (): Promise<SignInAccount | null> => {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user?.email) return null;
      const providers = (user.app_metadata?.providers as string[] | undefined) ?? [];
      return { email: user.email, via: providers.includes("google") ? "Google" : "Email" };
    },
    enabled: enabled && guestId !== null,
    staleTime: Infinity,
  });
  return q.data ?? null;
}
