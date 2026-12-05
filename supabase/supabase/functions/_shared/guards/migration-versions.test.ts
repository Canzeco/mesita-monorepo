// MESITA-2588 — no two migrations may share a version.
//
// The ledger (supabase_migrations.schema_migrations) is keyed by the
// filename's timestamp. When two PRs each landed a `20261021070000_*.sql`,
// the cloud recorded the first one and the GitHub integration skipped the
// second as already applied: `place_activity_liked_by` never existed in the
// cloud while every check on both PRs was green. Each branch was fine alone;
// only the merged tree had the duplicate, so this runs on every PR against
// the tree it would land.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { judgeAdded } from "./migration-versions.ts";

const MIGRATIONS_DIR = new URL("../../../migrations/", import.meta.url);

Deno.test("every migration file has its own version", () => {
  const byVersion = new Map<string, string[]>();
  for (const entry of Deno.readDirSync(MIGRATIONS_DIR)) {
    if (!entry.isFile || !entry.name.endsWith(".sql")) continue;
    const version = entry.name.split("_")[0];
    byVersion.set(version, [...(byVersion.get(version) ?? []), entry.name]);
  }
  const shared = [...byVersion.values()].filter((names) => names.length > 1);
  assertEquals(shared, [], "renumber one of each pair to a free version");
});

// MESITA-5636 — the test above judges one tree. A PR's tree is the one its
// checks ran on, so main can gain the same version afterwards and the old
// green still merges. `judgeAdded` judges a PR's added files against main as
// it is now; supabase/scripts/check-migration-versions.ts feeds it from git.

const MAIN = ["0001_init.sql", "20261206120000_place_like_counts.sql", "20261207120000_follower_count_read_at.sql"];

Deno.test("a new migration whose version main holds under another name is refused", () => {
  const [refusal, ...rest] = judgeAdded(["supabase/supabase/migrations/20261207120000_oldest_line_first.sql"], MAIN);
  assertEquals(rest, []);
  assertEquals(refusal.code, "MIGRATION_VERSION_TAKEN");
  assertStringIncludes(refusal.message, "main already holds as 20261207120000_follower_count_read_at.sql");
  assertStringIncludes(refusal.message, "Re-timestamp it to a version later than 20261207120000");
});

Deno.test("a new migration older than main's newest is refused with the re-timestamp sentence", () => {
  const [refusal, ...rest] = judgeAdded(["20261206130000_voucher_price_cap.sql"], MAIN);
  assertEquals(rest, []);
  assertEquals(refusal.code, "MIGRATION_VERSION_OLD");
  assertStringIncludes(refusal.message, "is older than main's newest migration");
  assertStringIncludes(
    refusal.message,
    "Re-timestamp it to a version later than 20261207120000 (main's newest, 20261207120000_follower_count_read_at.sql), then push.",
  );
});

Deno.test("a free, newest version passes; no new migration passes; a file main holds by name is not judged", () => {
  assertEquals(judgeAdded(["20261207120001_voucher_price_cap.sql"], MAIN), []);
  assertEquals(judgeAdded([], MAIN), []);
  assertEquals(judgeAdded(["20261206120000_place_like_counts.sql"], MAIN), []);
  assertEquals(judgeAdded(["20261207120001_notes.md"], MAIN), []);
  assertEquals(judgeAdded(["20261207120001_first.sql"], []), []);
});

Deno.test("versions compare as numbers: a 4-digit version is older than a 14-digit one", () => {
  assertEquals(judgeAdded(["9999_late.sql"], MAIN).map((r) => r.code), ["MIGRATION_VERSION_OLD"]);
  assertEquals(judgeAdded(["0002_tickets.sql"], ["0001_init.sql"]), []);
});

// The whole path, on a throwaway repository: the PR was green against the
// main it branched from, main then gained the same version, and the same
// command over the same PR commit now refuses. Needs run and write, which
// CI's `deno test --allow-all` grants and `deno task test` does not.
const canRun = (await Deno.permissions.query({ name: "run" })).state === "granted" &&
  (await Deno.permissions.query({ name: "write" })).state === "granted";

Deno.test({
  name: "a PR that was green is refused once main gains its version, or a later one",
  ignore: !canRun,
  async fn() {
    const repo = await Deno.makeTempDir({ prefix: "migration-versions-" });
    const dir = `${repo}/supabase/supabase/migrations`;
    const script = new URL("../../../../scripts/check-migration-versions.ts", import.meta.url).pathname;
    const run = async (cmd: string, args: string[]) => {
      const out = await new Deno.Command(cmd, {
        args,
        cwd: repo,
        stdout: "piped",
        stderr: "piped",
        env: { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GITHUB_ACTIONS: "" },
      }).output();
      return { code: out.code, text: new TextDecoder().decode(out.stdout) + new TextDecoder().decode(out.stderr) };
    };
    const git = async (...args: string[]) => {
      const r = await run("git", args);
      assert(r.code === 0, `git ${args.join(" ")}: ${r.text}`);
    };
    const commit = async (file: string) => {
      await Deno.writeTextFile(`${dir}/${file}`, "select 1;\n");
      await git("add", "-A");
      await git("commit", "-q", "--no-gpg-sign", "-m", file);
    };
    const judge = (...refs: string[]) =>
      run(Deno.execPath(), ["run", "--allow-read", "--allow-run=git", "--allow-env=GITHUB_ACTIONS", "--no-prompt", script, ...refs]);
    try {
      await Deno.mkdir(dir, { recursive: true });
      await git("init", "-q", "-b", "main");
      await git("config", "core.hooksPath", "/dev/null");
      await commit("20261205120000_base.sql");
      await git("branch", "old-main");
      await git("checkout", "-q", "-b", "pr");
      await commit("20261207120000_oldest_line_first.sql");

      // When the PR's checks ran, main was `old-main`: green.
      const green = await judge("--base", "old-main", "--head", "pr", "--main", "old-main");
      assertEquals(green.code, 0, green.text);

      // Main gains the same version. Same PR commit, same base: refused.
      await git("checkout", "-q", "main");
      await commit("20261207120000_follower_count_read_at.sql");
      const taken = await judge("--base", "old-main", "--head", "pr", "--main", "main");
      assertEquals(taken.code, 1, taken.text);
      assertStringIncludes(taken.text, "MIGRATION_VERSION_TAKEN");

      // Main's is a later one instead: the PR's is now older than main's newest.
      await git("mv", `${dir}/20261207120000_follower_count_read_at.sql`, `${dir}/20261208120000_follower_count_read_at.sql`);
      await git("commit", "-q", "--no-gpg-sign", "-m", "later");
      const old = await judge("--base", "old-main", "--head", "pr", "--main", "main");
      assertEquals(old.code, 1, old.text);
      assertStringIncludes(old.text, "MIGRATION_VERSION_OLD");
      assertStringIncludes(old.text, "Re-timestamp it to a version later than 20261208120000");

      // A PR with no migration is untouched, whatever main holds.
      await git("checkout", "-q", "-b", "no-migration", "old-main");
      await Deno.writeTextFile(`${repo}/readme.txt`, "x\n");
      await git("add", "-A");
      await git("commit", "-q", "--no-gpg-sign", "-m", "no migration");
      const none = await judge("--base", "old-main", "--head", "no-migration", "--main", "main");
      assertEquals(none.code, 0, none.text);
    } finally {
      await Deno.remove(repo, { recursive: true });
    }
  },
});
