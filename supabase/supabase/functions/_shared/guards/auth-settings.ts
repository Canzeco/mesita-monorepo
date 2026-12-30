// auth-settings (MESITA-8207): production's Auth settings that are not secret,
// kept in supabase/supabase/auth-settings.json. Pure: reads the file's text,
// decides what a push may write and says why it refuses.
// supabase/scripts/auth-settings.ts does the network and the exit codes.

export type Value = string | number | boolean | string[];
export type Settings = Record<string, Value>;
type Kind = "url" | "urls" | "boolean" | "count";

const PROVIDERS = [
  "anonymous_users", "apple", "azure", "bitbucket", "discord", "email", "facebook", "figma", "github", "gitlab",
  "google", "kakao", "keycloak", "linkedin_oidc", "notion", "phone", "slack", "slack_oidc", "spotify", "twitch",
  "twitter", "web3_ethereum", "web3_solana", "workos", "x", "zoom",
];

/** The only keys the file may hold, by their Management API name. A secret (a client secret, an SMTP
 *  password, a hook or Twilio key, a test code) is never added here: the repo and its logs are public. */
export const KEYS: Record<string, Kind> = {
  site_url: "url",
  uri_allow_list: "urls",
  disable_signup: "boolean",
  ...Object.fromEntries(PROVIDERS.map((p) => [`external_${p}_enabled`, "boolean" as const])),
  mailer_autoconfirm: "boolean",
  passkey_enabled: "boolean",
  saml_enabled: "boolean",
  security_manual_linking_enabled: "boolean",
  jwt_exp: "count",
  sessions_timebox: "count",
  sessions_inactivity_timeout: "count",
  sessions_single_per_user: "boolean",
  refresh_token_rotation_enabled: "boolean",
  security_refresh_token_reuse_interval: "count",
  rate_limit_email_sent: "count",
  rate_limit_sms_sent: "count",
  rate_limit_token_refresh: "count",
  rate_limit_verify: "count",
  rate_limit_anonymous_users: "count",
  rate_limit_otp: "count",
  rate_limit_web3: "count",
  smtp_max_frequency: "count",
  password_hibp_enabled: "boolean",
};

const isUrl = (v: unknown): v is string => typeof v === "string" && /^[a-z][a-z0-9+.-]*:\/\/[^\s,]+$/.test(v);

function valid(kind: Kind, v: unknown): boolean {
  switch (kind) {
    case "url":
      return isUrl(v);
    case "urls":
      return Array.isArray(v) && v.length > 0 && v.every(isUrl) && new Set(v).size === v.length;
    case "boolean":
      return typeof v === "boolean";
    case "count":
      return typeof v === "number" && Number.isInteger(v) && v >= 0;
  }
}

/** The file's settings, or an error naming every key it may not hold and every malformed value. */
export function parseSettings(text: string): Settings {
  const raw = JSON.parse(text);
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Error("auth-settings.json is not an object");
  const bad: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(KEYS, key)) bad.push(`${key}: unknown key (KEYS in _shared/guards/auth-settings.ts)`);
    else if (!valid(KEYS[key], value)) bad.push(`${key}: not a valid ${KEYS[key]}`);
  }
  if (bad.length) throw new Error(bad.join("\n"));
  return raw as Settings;
}

/** Production's answer cut down to the keys in KEYS, so nothing else can reach a log. The API sends
 *  the redirect list as one comma-separated string, and may send null for a setting never touched. */
export function readLive(raw: Record<string, unknown>): Settings {
  const out: Settings = {};
  for (const [key, kind] of Object.entries(KEYS)) {
    if (!Object.hasOwn(raw, key)) continue;
    const v = raw[key];
    if (kind === "urls") out[key] = String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    else if (kind === "boolean") out[key] = v === true;
    else if (kind === "count") out[key] = Number(v ?? 0);
    else out[key] = String(v ?? "");
  }
  return out;
}

export function same(a: Value | undefined, b: Value | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  return a === b;
}

export type Plan = {
  /** Keys to write: this push changed them and production still held the old value. */
  apply: string[];
  /** Keys production holds differently, for a reason this push does not explain. */
  drift: string[];
  /** Keys the Management API no longer answers with. */
  unknown: string[];
};

/** What a push may write. `before` is the file as main had it before the push, null when it had none.
 *  A key is written only when the push changed it AND production still holds its old value; any other
 *  difference is a change made by hand, or a key new to the file whose value is wrong, and is drift. */
export function plan(file: Settings, before: Settings | null, live: Settings): Plan {
  const out: Plan = { apply: [], drift: [], unknown: [] };
  for (const key of Object.keys(file)) {
    if (!Object.hasOwn(live, key)) out.unknown.push(key);
    else if (same(file[key], live[key])) continue;
    else if (before && Object.hasOwn(before, key) && same(before[key], live[key])) out.apply.push(key);
    else out.drift.push(key);
  }
  return out;
}

/** The PATCH body for `keys`, in the API's own shape. */
export function patchBody(file: Settings, keys: string[]): Record<string, string | number | boolean> {
  return Object.fromEntries(keys.map((k) => {
    const v = file[k];
    return [k, Array.isArray(v) ? v.join(",") : v];
  }));
}

/** One key's difference, `from` to `to`; a list names what comes and goes. */
export function describe(key: string, from: Value | undefined, to: Value | undefined): string {
  if (Array.isArray(to) || Array.isArray(from)) {
    const a = Array.isArray(from) ? from : [];
    const b = Array.isArray(to) ? to : [];
    return [
      `${key}:`,
      ...b.filter((x) => !a.includes(x)).map((x) => `  + ${x}`),
      ...a.filter((x) => !b.includes(x)).map((x) => `  - ${x}`),
    ].join("\n");
  }
  return `${key}: ${from ?? "(not in the file)"} -> ${to ?? "(not in the file)"}`;
}
