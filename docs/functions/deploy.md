# How a function reaches the cloud and leaves it

## Reaching the cloud

On every push to `main`, the Supabase GitHub integration deploys every function declared in `supabase/supabase/config.toml`. Deploying only adds. A function's version number counts redeploys, not changes: the integration redeploys every function that bundles supabase-js on every push.

## Leaving it

Retiring a function is two edits: its folder and its `config.toml` block. `.github/workflows/supabase-deploy.yml` then deletes the cloud copy 3 days after the folder leaves `main`. It runs on every merge that touches functions and daily; `supabase/scripts/cleanup-retired-efs.sh` decides.

- **The keep list.** A retired slug that something outside the current code still calls (an old phone build, a guest's calendar subscription) is listed in `supabase/scripts/retired-efs-keep.txt` with its caller. The cleanup never deletes or counts a listed slug, and deletes it on the run after it comes off the list.
- **A kept slug runs its old bundle.** One whose old code spends money without today's guards leaves the list at once if its logs show no real caller, and is deleted by hand.
- **Deletes are checked.** A delete can answer "Deleted" and take the function offline yet leave it in the function list. So the script lists again after its deletes, deletes a slug still listed once more, and fails the run on one that survives that.
- **The cap.** A run deletes at most 5, the ones whose folders left `main` first, and leaves the rest for the next run, so a backlog drains on its own. Dispatching the workflow with `max_delete` set to the count clears it in one run.
- **The audit.** The weekly pipeline audit flags a retired slug still deployed 4 days after its folder left `main` (`PA-EF-DRIFT`), and lists a kept slug as a note, never a finding.
