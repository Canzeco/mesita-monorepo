# Operations

Operations is how Mesita runs in the world: where each piece is hosted, how code gets there, how it is switched on and off, how it is rolled back, how it is protected, and who holds the keys. Mesita has exactly one environment, production. There is no staging copy of the database or the apps, so unfinished work ships dark behind a feature flag in `app_config.feature_flags`, and every deploy has a known way back.

The main flow: a squash PR merges to `main`, and each host picks up its own part. Vercel builds the five web apps whose folders changed, Supabase's GitHub integration applies new migrations and redeploys the Edge Functions, Render deploys a new version of the Enricher's workflow, and a GitHub workflow pushes the ElevenLabs agents. The phone app is the exception: it is built on Pato's Mac and published through Expo only when he asks, never by a merge. A merge is therefore a production release, and a rollback is a revert PR, with a faster stopgap where the host offers one.

Key words: **production** (the only environment), **feature flag** (a key of `app_config.feature_flags`, on only for the boolean `true`), **stopgap** (a host-side rollback that buys time before the revert PR lands), **forward migration** (the only way schema moves back). One human, Pato, holds every console; agents reach vendors only through MCP connectors or CLIs signed in on his machine.

## Topics

- [Where Mesita runs](environment.md)
- [Auth settings](auth-settings.md)
- [Feature flags](feature-flags.md)
- [Scheduled jobs](scheduled-jobs.md)
- [Rollback](rollback.md)
- [Security headers](security-headers.md)
- [Vendors, access and secrets](vendors-access-secrets.md)
- [Gone for good](gone.md)
