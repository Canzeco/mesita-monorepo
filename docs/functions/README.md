# Functions

**No inventory.** There is no list of Edge Functions here, and there should not be one.

Every function already describes itself — the `// Supabase Edge Function — <name>` header at the top of `supabase/supabase/functions/<name>/index.ts`. That header sits next to the code it describes, so it cannot drift. A copy of it here drifts the moment a function is added, renamed, or deleted. Docs EXPLAIN; they do not inventory.

The naming convention carries the rest. `<caller>-<verb>-<name>` — the caller prefix IS the ACL: one door per caller, never shared. Natural callers may invoke artificial ones, never the reverse. Clients call functions, never the DB: the chain is always app client → Edge Function → Postgres, and the function is the only thing that reads or writes the database. The two things a client calls on Supabase directly, Auth and Storage, are not the database (📱 [Apps](../apps/README.md)).

To read the whole surface at once, generate it from the headers instead of looking it up here:

```bash
cd supabase/supabase/functions && head -3 */index.ts
```

## Topics

- [The caller registry](callers.md)
- [How a function serves](serving.md)
- [How a function opens](doors.md)
- [How a function reaches the cloud and leaves it](deploy.md)
