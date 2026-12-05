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
import { judgeAdded, judgeNewest, namedNewest, withNewest } from "./migration-versions.ts";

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

// MESITA-5840 — a check is read at merge as it was when it ran, so the minute
// between main gaining a migration and the re-run let an older one merge. A PR
// that adds a migration names the newest one in `migrations.newest`; the last
// test below shows what that line does at the merge.

Deno.test("a PR that adds a migration must name the newest one in migrations.newest", () => {
  const mine = "20261207120001_voucher_price_cap.sql";
  const tree = [...MAIN, mine];
  const header = "# The newest migration, on the one line below.\n";
  assertEquals(judgeNewest([mine], MAIN, tree, `${header}${mine}\n`), []);

  for (const text of [null, header, `${header}20261207120000_follower_count_read_at.sql\n`, `${mine}\n${MAIN[0]}\n`]) {
    const [refusal, ...rest] = judgeNewest([mine], MAIN, tree, text);
    assertEquals(rest, []);
    assertEquals(refusal.code, "MIGRATION_NEWEST_UNNAMED");
    assertEquals(refusal.file, mine);
    assertStringIncludes(refusal.message, `the newest migration here is ${mine}`);
    assertStringIncludes(refusal.message, "deno task migration-versions --base origin/main --write");
    assertStringIncludes(refusal.message, "re-timestamp this migration to a version later than main's newest");
  }

  // Two added: the later one is the name.
  const two = ["20261207120001_a.sql", "20261207120002_b.sql"];
  assertEquals(judgeNewest(two, MAIN, [...MAIN, ...two], "20261207120002_b.sql\n"), []);
  assertEquals(judgeNewest(two, MAIN, [...MAIN, ...two], "20261207120001_a.sql\n").length, 1);
});

Deno.test("a PR that adds no migration is not judged, whatever migrations.newest says", () => {
  assertEquals(judgeNewest([], MAIN, MAIN, null), []);
  assertEquals(judgeNewest([], MAIN, MAIN, "0001_init.sql\n"), []);
  assertEquals(judgeNewest([MAIN[1]], MAIN, MAIN, "0001_init.sql\n"), []);
  assertEquals(judgeNewest(["notes.md"], MAIN, MAIN, null), []);
});

Deno.test("migrations.newest holds comments and one name; writing the name keeps the comments", () => {
  assertEquals(namedNewest("# why\n\n  0001_init.sql  \n"), "0001_init.sql");
  assertEquals(namedNewest("# why\n"), undefined);
  assertEquals(namedNewest("a.sql\nb.sql\n"), undefined);
  assertEquals(namedNewest(null), undefined);
  assertEquals(withNewest("# why\n# how\n0001_init.sql\n", "0002_b.sql"), "# why\n# how\n0002_b.sql\n");
  assertEquals(withNewest(null, "0002_b.sql"), "0002_b.sql\n");
});

// The whole path, on a throwaway repository: the PR was green against the
// main it branched from, main then gained the same version, and the same
// command over the same PR commit now refuses. Needs run and write, which
// `deno task test` grants (--allow-all, as CI runs it); skipped under less.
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
    // As a PR does it: the migration, and its name in migrations.newest.
    const commit = async (file: string) => {
      await Deno.writeTextFile(`${dir}/${file}`, "select 1;\n");
      await Deno.writeTextFile(`${repo}/supabase/supabase/migrations.newest`, `# the newest migration\n${file}\n`);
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
      await Deno.writeTextFile(`${repo}/supabase/supabase/migrations.newest`, "# the newest migration\n20261208120000_follower_count_read_at.sql\n");
      await git("add", "-A");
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

// MESITA-5840, the acceptance case: two PRs each add a migration and each is
// green; the newer one lands; the older one is merged within the minute, on
// its old green. `git merge-tree` is the merge GitHub would make: it cannot,
// because both changed the line of migrations.newest. The PR then takes main
// in, and the check names the fault with the re-timestamp sentence.
Deno.test({
  name: "after a newer migration lands, an older PR cannot merge: it conflicts, then is told to re-timestamp",
  ignore: !canRun,
  async fn() {
    const repo = await Deno.makeTempDir({ prefix: "migration-newest-" });
    const dir = `${repo}/supabase/supabase/migrations`;
    const newest = `${repo}/supabase/supabase/migrations.newest`;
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
    const save = async (message: string) => {
      await git("add", "-A");
      await git("commit", "-q", "--no-gpg-sign", "-m", message);
    };
    const judge = (...args: string[]) =>
      run(Deno.execPath(), ["run", "--allow-read", "--allow-write", "--allow-run=git", "--allow-env=GITHUB_ACTIONS", "--no-prompt", script, ...args]);
    // The merge GitHub makes of a PR into main: exit 0 and a tree, or exit 1 and the conflicts.
    const mergeInto = (main: string, pr: string) => run("git", ["merge-tree", "--write-tree", "--name-only", main, pr]);
    try {
      await Deno.mkdir(dir, { recursive: true });
      await git("init", "-q", "-b", "main");
      await git("config", "core.hooksPath", "/dev/null");
      await Deno.writeTextFile(`${dir}/20261205120000_base.sql`, "select 1;\n");
      await Deno.writeTextFile(newest, "# the newest migration, on the one line below\n20261205120000_base.sql\n");
      await save("base");

      // A PR that adds a migration and does not name it is refused; --write names it.
      await git("checkout", "-q", "-b", "older");
      await Deno.writeTextFile(`${dir}/20261218033700_credit_terms.sql`, "select 1;\n");
      const unnamed = await judge("--base", "main");
      assertEquals(unnamed.code, 1, unnamed.text);
      assertStringIncludes(unnamed.text, "MIGRATION_NEWEST_UNNAMED");
      const wrote = await judge("--base", "main", "--write");
      assertEquals(wrote.code, 0, wrote.text);
      assertEquals(await Deno.readTextFile(newest), "# the newest migration, on the one line below\n20261218033700_credit_terms.sql\n");
      await save("older");

      await git("checkout", "-q", "-b", "newer", "main");
      await Deno.writeTextFile(`${dir}/20261218110000_push_per_row.sql`, "select 1;\n");
      assertEquals((await judge("--base", "main", "--write")).code, 0);
      await save("newer");

      // A PR with no migration.
      await git("checkout", "-q", "-b", "no-migration", "main");
      await Deno.writeTextFile(`${repo}/readme.txt`, "x\n");
      await save("no migration");

      // Both are green against main, and both would merge: a free, newest version merges as today.
      for (const pr of ["older", "newer"]) {
        const green = await judge("--base", "main", "--head", pr);
        assertEquals(green.code, 0, green.text);
        assertEquals((await mergeInto("main", pr)).code, 0);
      }

      // The newer one lands (a squash, as on main).
      await git("checkout", "-q", "main");
      await git("merge", "-q", "--squash", "newer");
      await save("newer (#2)");

      // The older one is merged right away, on its old green: there is no merge to make.
      const refused = await mergeInto("main", "older");
      assertEquals(refused.code, 1, refused.text);
      assertStringIncludes(refused.text, "supabase/supabase/migrations.newest");
      // A PR with no migration is untouched.
      assertEquals((await mergeInto("main", "no-migration")).code, 0);

      // It takes main in. Whichever name it keeps on the line, the check refuses with the sentence.
      await git("checkout", "-q", "older");
      assertEquals((await run("git", ["merge", "--no-gpg-sign", "main"])).code, 1);
      for (const kept of ["20261218033700_credit_terms.sql", "20261218110000_push_per_row.sql"]) {
        await Deno.writeTextFile(newest, `# the newest migration, on the one line below\n${kept}\n`);
        const old = await judge("--base", "main");
        assertEquals(old.code, 1, old.text);
        assertStringIncludes(old.text, "MIGRATION_VERSION_OLD");
        assertStringIncludes(old.text, "Re-timestamp it to a version later than 20261218110000");
      }

      // Re-timestamped and named: green, and it merges.
      await git("mv", `${dir}/20261218033700_credit_terms.sql`, `${dir}/20261218110100_credit_terms.sql`);
      assertEquals((await judge("--base", "main", "--write")).code, 0);
      await save("take main in, re-timestamp");
      const again = await judge("--base", "main", "--head", "older");
      assertEquals(again.code, 0, again.text);
      assertEquals((await mergeInto("main", "older")).code, 0);

      // The other order: the older one lands first. The newer one conflicts too,
      // takes main in and keeps its own name, with nothing to re-timestamp.
      await git("checkout", "-q", "-b", "later", "main");
      await Deno.writeTextFile(`${dir}/20261219090000_fee_returned.sql`, "select 1;\n");
      assertEquals((await judge("--base", "main", "--write")).code, 0);
      await save("later");
      await git("checkout", "-q", "main");
      await git("merge", "-q", "--squash", "older");
      await save("older (#1)");
      assertEquals((await mergeInto("main", "later")).code, 1);
      await git("checkout", "-q", "later");
      assertEquals((await run("git", ["merge", "--no-gpg-sign", "main"])).code, 1);
      const kept = await judge("--base", "main", "--write");
      assertEquals(kept.code, 0, kept.text);
      assertEquals(await Deno.readTextFile(newest), "# the newest migration, on the one line below\n20261219090000_fee_returned.sql\n");
    } finally {
      await Deno.remove(repo, { recursive: true });
    }
  },
});
