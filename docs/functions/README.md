# Functions

**No inventory.** There is no list of Edge Functions here, and there should not be one.

Every function already describes itself — the `// Supabase Edge Function — <name>` header at the top of `supabase/supabase/functions/<name>/index.ts`. That header sits next to the code it describes, so it cannot drift. A copy of it here drifts the moment a function is added, renamed, or deleted. Docs EXPLAIN; they do not inventory.

The naming convention carries the rest. `<caller>-<thing>-<verb>` (`admin-admins-list`, `consumer-place-get`) — the caller prefix IS the ACL: one door per caller, never shared. Natural callers may invoke artificial ones, never the reverse. Clients call functions, never the DB: the chain is always app client → Edge Function → Postgres, and the function is the only thing that reads or writes the database. The two things a client calls on Supabase directly, Auth and Storage, are not the database (📱 [Apps](../apps/README.md)).

**The one exception: the warm ping.** pg_cron's `keep-console-warm` job (MESITA-5468) calls the consoles' first-load functions, natural-caller ones (`business-*`, `admin-*`), every 30 s with the header `x-mesita-warm: 1`. That is cron reaching a door that is not its own, and it is allowed because the ping never reaches the handler: `servedHandler` in `_shared/core/http.ts` answers it first with a 204, no auth, no data, nothing written, so the isolate stays warm for the next real click. The job's list of functions lives in the cron job itself (`cron.job`), not here.

To read the whole surface at once, generate it from the headers instead of looking it up here:

```bash
cd supabase/supabase/functions && head -3 */index.ts
```

## Topics

- [The caller registry](callers.md)
- [How a function serves](serving.md)
- [How a function opens](doors.md)
- [How a function reaches the cloud and leaves it](deploy.md)
