# Functions

Mesita's backend is a set of Supabase Edge Functions, one small HTTP endpoint each, under `supabase/supabase/functions/<name>/index.ts`. Every app (the phone app, the five web apps), every vendor webhook, every cron job and the Render enricher reaches the database only through one of them: the chain is always client → Edge Function → Postgres. The two Supabase services a client calls directly, Auth and Storage, are not the database.

**The name is the access rule.** A function is named `<caller>-<thing>-<verb>` (`consumer-place-get`, `admin-admins-list`, `cron-wallet-settle`). The first word is its one caller, from a closed set of nine (`consumer`, `business`, `service`, `admin`, `agent`, `webhook`, `cron`, `internal`, `public`), and that caller decides which door the function opens through: a signed-in guest, a Google sign-in, a super-admin, a shared secret, a service-role token. A function never serves two kinds of caller. Tests read the names and the apps' source, so a call from the wrong app fails CI.

**There is no inventory here, on purpose.** Each function describes itself in the header comment at the top of its `index.ts` (`// Supabase Edge Function — <name>`, then what it does, its body, its answers and its errors). That text sits beside the code and changes with it; a copy here would drift the day a function is added or renamed. To read the whole surface at once, print the headers:

```bash
cd supabase/supabase/functions && head -12 */index.ts
```

Every function follows the same life: it **serves** through one wrapper (`serveJson`) that answers a keep-warm ping, refuses an outdated phone app and turns a crash into a readable JSON error; it **opens** through its caller's door in `_shared/core/request.ts`; it does its work in a shared domain module under `_shared/`; and it **deploys** when its folder and its `config.toml` block reach `main`, and leaves the cloud three days after both are deleted.

## Topics

- [Names and callers](callers.md)
- [How a function serves](serving.md)
- [How a function opens](doors.md)
- [Shared code](shared-code.md)
- [How a function deploys and is retired](deploy.md)
- [A guest's own places](my-places.md)
