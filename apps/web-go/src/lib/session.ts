import { cookies } from "next/headers";
import { readSupabaseEnv } from "./supabase/env";

// WHO THE PERSON IS IN GO (docs/future/mesita-go.md): the session a phone code
// opened, in one cookie the page's scripts cannot read, for 24 hours from the
// code and never longer. Go's server holds it and calls for them; proxy.ts
// renews its access inside those hours. Server only.

export const SESSION_COOKIE = "go_session";
export const SESSION_MS = 24 * 60 * 60 * 1000;

export type Session = {
  access: string;
  refresh: string;
  /** When Go forgets them, whatever Auth says. */
  until: number;
  /** Whose account it is, as the page says it. */
  name: string;
};

export type AuthAnswer =
  | { ok: true; access: string; refresh: string }
  | { ok: false; status: number; code: string | null; message: string | null };

/** The cookie's session, or null once its hours are over. */
export function sessionFrom(raw: string | undefined, now = Date.now()): Session | null {
  try {
    const s = JSON.parse(raw ?? "") as Partial<Session> | null;
    if (!s || typeof s.access !== "string" || typeof s.refresh !== "string" || typeof s.until !== "number") return null;
    // A cookie edited to last longer still ends a day from now at most.
    if (!s.access || !s.refresh || !(s.until > now) || s.until > now + SESSION_MS) return null;
    return { access: s.access, refresh: s.refresh, until: s.until, name: typeof s.name === "string" ? s.name : "" };
  } catch {
    return null;
  }
}

export const cookieRules = (maxAge: number) => ({ httpOnly: true, secure: true, sameSite: "lax", path: "/reservations", maxAge }) as const;

/** The cookie that keeps `session` for what is left of its hours. */
export function sessionCookie(session: Session, now = Date.now()) {
  return [SESSION_COOKIE, JSON.stringify(session), cookieRules(Math.max(0, Math.floor((session.until - now) / 1000)))] as const;
}

/** Whether the access token ends within a minute; an unreadable one has. */
export function accessEnds(access: string, now = Date.now()): boolean {
  try {
    const claims = JSON.parse(atob(access.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: unknown };
    return typeof claims.exp !== "number" || claims.exp * 1000 < now + 60_000;
  } catch {
    return true;
  }
}

export async function readSession(): Promise<Session | null> {
  return sessionFrom((await cookies()).get(SESSION_COOKIE)?.value);
}

async function askAuth(path: string, body: unknown, access?: string): Promise<AuthAnswer> {
  const { url, publishableKey } = readSupabaseEnv();
  try {
    const res = await fetch(`${url}/auth/v1/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: publishableKey, ...(access ? { Authorization: `Bearer ${access}` } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && typeof data?.access_token === "string" && typeof data.refresh_token === "string") {
      return { ok: true, access: data.access_token, refresh: data.refresh_token };
    }
    return {
      ok: false,
      status: res.status,
      code: typeof data?.error_code === "string" ? data.error_code : null,
      message: typeof data?.msg === "string" ? data.msg : null,
    };
  } catch (err) {
    console.error("[go] auth did not answer", err instanceof Error ? err.name : "unknown");
    return { ok: false, status: 0, code: null, message: null };
  }
}

/** Trades the texted code for a session. */
export const verifyCode = (phone: string, token: string) => askAuth("verify", { type: "sms", phone, token });
export const renewAccess = (refresh: string) => askAuth("token?grant_type=refresh_token", { refresh_token: refresh });
/** Ends this session in Auth; the other devices of the person stay in. */
export const endSession = (session: Session) => askAuth("logout?scope=local", {}, session.access);
