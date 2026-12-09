"use client";

import {
  createClient,
  type Session,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";

import { supabaseEnv } from "./env";

// THE GUEST'S OWN SESSION, FOR ADD A PLACE ONLY (MESITA-6500, Pato
// 2026-12-09: "use exactly same backend as mobile app"): the phone app's SMS
// code signs the guest in, supabase-js keeps the session in this browser, and
// only Add a place's calls carry it. Every read stays on browserSupabase(),
// the publishable key alone.
let client: SupabaseClient | null = null;
type State = { ready: boolean; session: Session | null };
let state: State = { ready: false, session: null };
const listeners = new Set<() => void>();

function publish(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

export function sessionSupabase(): SupabaseClient {
  if (!client) {
    const { url, publishableKey } = supabaseEnv();
    client = createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: "mesita-web-guest",
      },
    });
    client.auth.onAuthStateChange((_event, session) =>
      publish({ ready: true, session }),
    );
    void client.auth
      .getSession()
      .then(({ data }) => publish({ ready: true, session: data.session }));
  }
  return client;
}

const SERVER: State = { ready: false, session: null };

/** The guest's session: `ready` false until the browser has read it. */
export function useGuestSession(): State {
  return useSyncExternalStore(
    (l) => {
      sessionSupabase();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => SERVER,
  );
}
