// WHAT NOBODY IMPORTS (MESITA-7808). An export no other file imports, or a
// file nobody imports, fails `pnpm lint`. It reads every script under FOLDERS
// and follows each import, static or not, through every re-export to the file
// that declares the name: a name an index.ts passes on counts only if somebody
// imports it from there. An export only a test imports also fails, unless its
// own file uses it. Routes, configs, plugins, tests, scripts and
// src/generated are read by something else: their own exports are never
// reported, and what they re-export counts as used. KEEP is the one way to
// keep an export this check cannot see used.
// Not caught: unused exports of a module read whole (`import().then()`,
// `const m = await import()`, `const m = require()`); an export only its own
// file uses, once a test reads that file whole; an export only a test imports,
// when a local of the same name stands in its file; and files that only import
// each other through type-only imports.
// A browser's twin (`x.web.ts` beside `x.ts`, MESITA-8138) is read for what it
// imports and never reported: the web build takes it in place of its base, so
// its exports are the base's. Any other platform file still stops the check.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** `path name` → why the export stays: "shared/src/lib/x.ts name": "…". */
const KEEP = {};

const FOLDERS = ["shared", "consumer", "business", "wallet", "test", "lint", "scripts"];
/** The apps have well over this many files: reading fewer means a folder moved. */
const FEWEST = 500;
const ENDINGS = [".ts", ".tsx", ".js", ".mjs"];
const PLATFORM = /\.(ios|android|web|native)\.(ts|tsx|js|mjs)$/;

const isTest = (file) => /\.test\.\w+$/.test(file) || file.startsWith("test/");
/** Whose exports are reported: the `src` folders', minus what a framework or a generator reads. */
const isReported = (file) =>
  /^(shared|consumer|business|wallet)\/src\//.test(file) &&
  !/^(consumer|business|wallet)\/src\/app\//.test(file) &&
  !/^\w+\/src\/generated\//.test(file) &&
  !isTest(file) &&
  !PLATFORM.test(file) &&
  !file.endsWith(".d.ts");

/** Every script under `folder`, by its path from `root`. */
function scripts(root, folder) {
  if (!existsSync(join(root, folder))) return [];
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (["node_modules", "dist", ".expo"].includes(entry.name) || path.startsWith("lint/fixture")) return [];
    if (entry.isDirectory()) return scripts(root, path);
    return ENDINGS.some((ending) => entry.name.endsWith(ending)) ? [path] : [];
  });
}

/** The script `path` names from `file`; null for a package or a file of
 *  another kind (svg, jpg, json); undefined when it names nothing. */
function resolvePath(root, files, file, path) {
  let base;
  if (/^@\/(features|generated)\/business(\/|$)/.test(path)) base = `business/src/${path.slice(2)}`;
  else if (path.startsWith("@/")) base = `shared/src/${path.slice(2)}`;
  else if (path.startsWith(".")) base = join(dirname(file), path);
  else return null;
  const script = ["", ...ENDINGS, ...ENDINGS.map((ending) => `/index${ending}`)].map((end) => base + end).find((name) => files.has(name));
  if (script) return script;
  const other = join(root, base);
  const isOther = existsSync(other) && statSync(other).isFile() && !ENDINGS.some((ending) => base.endsWith(ending));
  return isOther ? null : undefined;
}

/** `x.name`, `{ name: 1 }`, `const name`: the word, not the export. */
const isLabel = (node, up = node.parent) =>
  (up.name === node && !ts.isShorthandPropertyAssignment(up)) || up.propertyName === node || (ts.isQualifiedName(up) && up.right === node);

/** How a file reads `name` outside `declarations`: how often, how often
 *  through `typeof`, and the members it reads (null: it is passed on whole). */
function reads(source, name, declarations = []) {
  // What declares it: the variable, else the whole statement.
  const own = declarations.map((node) => {
    while (node.parent !== source && !ts.isVariableDeclaration(node)) node = node.parent;
    return node;
  });
  const members = new Set();
  let count = 0;
  let typeofs = 0;
  let whole = false;
  const visit = (node) => {
    if (own.includes(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression)) return;
    if (ts.isIdentifier(node) && node.text === name && !isLabel(node)) {
      const up = node.parent;
      count += 1;
      if (ts.isPropertyAccessExpression(up)) members.add(up.name.text);
      else if (ts.isQualifiedName(up)) members.add(up.right.text);
      else whole = true;
      let query = up;
      while (ts.isQualifiedName(query)) query = query.parent;
      if (ts.isTypeQueryNode(query)) typeofs += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { count, typeofs, members: whole || members.size === 0 ? null : [...members] };
}

/** One file: what it exports (name → line, declarations, and where a
 *  re-export comes from), the names it uses of others, the files it imports. */
function readModule(root, files, file) {
  const source = ts.createSourceFile(file, readFileSync(join(root, file), "utf8"), ts.ScriptTarget.Latest, true);
  const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const module = { source, exports: new Map(), stars: [], uses: [], imports: new Set(), broken: [], mocks: [] };
  if (source.parseDiagnostics.length > 0) module.broken.push(`${file} does not parse`);
  const imported = new Map();

  const follow = (node, path) => {
    const to = resolvePath(root, files, file, path);
    if (to === undefined) module.broken.push(`${file}:${lineOf(node)} imports ${path}, which is no file`);
    if (to) module.imports.add(to);
    return to;
  };
  const use = (to, name) => to && module.uses.push({ to, name });
  const add = (name, node, more) => {
    const known = module.exports.get(name);
    if (known) known.declarations.push(node);
    else module.exports.set(name, { line: lineOf(node), declarations: [node], ...more });
  };
  const addBinding = (name) => {
    if (ts.isIdentifier(name)) add(name.text, name);
    else name.elements.forEach((element) => element.name && addBinding(element.name));
  };
  // `require(…).x` and `const { x } = require(…)` use x; anything else, every name.
  const useCall = (to, call) => {
    let node = call;
    const wraps = [ts.isAwaitExpression, ts.isParenthesizedExpression, ts.isAsExpression];
    while (wraps.some((is) => is(node.parent))) node = node.parent;
    const up = node.parent;
    if (ts.isPropertyAccessExpression(up) && !["then", "catch", "finally"].includes(up.name.text)) use(to, up.name.text);
    else if (ts.isVariableDeclaration(up) && ts.isObjectBindingPattern(up.name) && !up.name.elements.some((e) => e.dotDotDotToken)) {
      up.name.elements.forEach((element) => use(to, (element.propertyName ?? element.name).text));
    } else use(to, "*");
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      const to = follow(node, node.moduleSpecifier.text);
      const clause = node.importClause;
      const named = clause?.namedBindings;
      if (to && clause?.name) imported.set(clause.name.text, { to, name: "default" });
      if (to && named && ts.isNamespaceImport(named)) imported.set(named.name.text, { to, name: "*" });
      else if (to) named?.elements.forEach((e) => imported.set(e.name.text, { to, name: (e.propertyName ?? e.name).text }));
    } else if (ts.isExportDeclaration(node)) {
      const to = node.moduleSpecifier ? follow(node, node.moduleSpecifier.text) : null;
      const passed = (name) => ({ passed: node.moduleSpecifier !== undefined, from: to ? { to, name } : undefined });
      if (!node.exportClause) module.stars.push(...(to ? [to] : []));
      else if (ts.isNamespaceExport(node.exportClause)) add(node.exportClause.name.text, node, passed("*"));
      else {
        const given = node.exportClause.elements.map((e) => [e, (e.propertyName ?? e.name).text]);
        given.forEach(([element, local]) => add(element.name.text, element, { local, ...passed(local) }));
      }
    } else if (ts.isExportAssignment(node)) {
      add("default", node, { local: ts.isIdentifier(node.expression) ? node.expression.text : undefined });
    } else if (node.parent === source && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (node.modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) add("default", node, { local: node.name?.text });
      else if (ts.isVariableStatement(node)) node.declarationList.declarations.forEach((d) => addBinding(d.name));
      else if (node.name) add(node.name.text, node.name);
    } else if (ts.isImportTypeNode(node)) {
      let name = node.qualifier;
      while (name && ts.isQualifiedName(name)) name = name.left;
      use(follow(node, node.argument.literal.text), name?.text ?? "*");
    } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const callee = node.expression.kind === ts.SyntaxKind.ImportKeyword ? "import" : node.expression.getText(source);
      const path = node.arguments[0];
      // A path built from parts is skipped.
      if (ts.isStringLiteralLike(path) && /^(import|require|jest\.requireActual)$/.test(callee)) useCall(follow(node, path.text), node);
      // A mock is not a use, but it must name a file.
      if (ts.isStringLiteralLike(path) && /^jest\.(mock|doMock)$/.test(callee) && resolvePath(root, files, file, path.text) === undefined) {
        module.mocks.push(`${file}:${lineOf(node)} ${path.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  // An import then `export { x }` is a re-export; every other import is a use.
  const passedOn = new Set();
  for (const entry of module.exports.values()) {
    if (entry.passed || !imported.has(entry.local)) continue;
    Object.assign(entry, { passed: true, from: imported.get(entry.local) });
    passedOn.add(entry.local);
  }
  for (const [local, { to, name }] of imported) {
    const read = passedOn.has(local) || name === "*" ? reads(source, local) : null;
    if (passedOn.has(local) && read.count === 0) continue;
    // A namespace read only as `x.name` is used name by name.
    if (name === "*" && read.members) read.members.forEach((member) => use(to, member));
    else use(to, name);
  }
  return module;
}

/** How to repair an export: it is passed on, named by a test, used in its own file, or nowhere. */
function repairOf(entry, own, testNames) {
  if (entry.passed) return "Delete the re-export.";
  if (testNames) return "Delete it and its test.";
  if (own.count === 0) return "Delete it.";
  return own.typeofs === own.count ? "Write the type out and delete the constant." : "Remove the word export.";
}

/** What is wrong under `root`, held to `keep`: `broken` when this check itself
 *  cannot read the app, else the findings in it. */
function exportProblems(root, keep) {
  const found = FOLDERS.flatMap((folder) => scripts(root, folder)).sort();
  // A browser's twin stands beside the file it replaces, with the SAME ending:
  // Metro tries x.ts before x.web.tsx, so a twin of another ending is never used.
  const isTwin = (file) => /\.web\.\w+$/.test(file) && found.includes(file.replace(/\.web(\.\w+)$/, "$1"));
  const files = new Set(found.filter((file) => !PLATFORM.test(file) || isTwin(file)));
  const modules = new Map([...files].map((file) => [file, readModule(root, files, file)]));
  const broken = [
    ...(found.length < FEWEST ? [`read ${found.length} source files under ${FOLDERS.join(", ")}, expected at least ${FEWEST}`] : []),
    ...found.filter((file) => PLATFORM.test(file) && !isTwin(file)).map((file) => `${file} is a platform file, which this check cannot resolve yet`),
    ...[...modules.values()].flatMap((module) => module.broken),
  ];

  // `path name` → the files that use it, followed through every re-export.
  const users = new Map();
  const mark = (to, name, by, seen = new Set()) => {
    const key = `${to} ${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    const module = modules.get(to);
    if (name === "*") module.exports.forEach((_, each) => mark(to, each, by, seen));
    const entry = module.exports.get(name);
    if (!entry) module.stars.forEach((star) => mark(star, name, by, seen));
    if (entry && by !== to) users.set(key, (users.get(key) ?? new Set()).add(by));
    if (entry?.from) mark(entry.from.to, entry.from.name, by, seen);
  };
  for (const [file, module] of modules) {
    for (const { to, name } of module.uses) mark(to, name, file);
    if (isReported(file)) continue;
    // Read by a framework or a generator: what it re-exports is used.
    for (const { from } of module.exports.values()) if (from) mark(from.to, from.name, file);
    for (const star of module.stars) mark(star, "*", file);
  }

  const problems = [];
  const kept = new Set();
  const importedFiles = new Set([...modules].flatMap(([file, module]) => [...module.imports].filter((to) => to !== file)));
  for (const [file, module] of modules) {
    problems.push(...module.mocks.map((mock) => `STALE MOCK: ${mock}\nCorrect the path or delete the mock.`));
    if (!isReported(file)) continue;
    if (!importedFiles.has(file)) problems.push(`UNUSED FILE: ${file}\nDelete it.`);
    for (const [name, entry] of module.exports) {
      const key = `${file} ${name}`;
      const by = [...(users.get(key) ?? [])];
      if (by.some((user) => !isTest(user))) continue;
      const own = reads(module.source, entry.local ?? name, entry.declarations);
      // `export default x` and `export { x as y }` use x in its own file.
      if ([...module.exports].some(([other, { local, passed }]) => other !== name && local === name && !passed)) own.count += 1;
      if (by.length > 0 && own.count > 0 && !entry.passed) continue;
      // A test that reads the module whole does not test this name.
      const testNames = by.some((user) => modules.get(user).source.text.includes(name));
      if (key in keep) kept.add(key);
      else problems.push(`UNUSED EXPORT: ${file}:${entry.line} ${name}\n${repairOf(entry, own, testNames)}`);
    }
  }
  const stale = Object.keys(keep).filter((key) => !kept.has(key));
  problems.push(...stale.map((key) => `STALE KEEP: ${key}\nDelete the entry.`));
  return { broken, problems, count: found.length };
}

/** A file it cannot follow may be the app's mistake; the rest is this check's own. */
const checkBroken = (what) =>
  !what.startsWith("fixture:") && /(which is no file|does not parse)$/.test(what)
    ? `CHECK BROKEN: ${what}\nCorrect the path or the file. If both are right, fix lint/check-exports.mjs.`
    : `CHECK BROKEN: ${what}\nFix lint/check-exports.mjs, not the app.`;

const app = dirname(dirname(fileURLToPath(import.meta.url)));

// The fixture breaks the rule in every way; each must be refused, and nothing else.
const WRONG = [
  "read 21 source files under shared, consumer, business, wallet, test, lint, scripts, expected at least 500",
  "shared/src/lib/screen.ios.ts is a platform file, which this check cannot resolve yet",
  "shared/src/lib/lost.ts:2 imports ./nowhere, which is no file",
  "shared/src/lib/torn.ts does not parse",
  "UNUSED EXPORT: shared/src/lib/actual.ts:6 idle → Delete it.",
  "UNUSED EXPORT: shared/src/lib/aliased.ts:3 main → Remove the word export.",
  "UNUSED EXPORT: shared/src/lib/aliased.ts:4 named → Remove the word export.",
  "UNUSED EXPORT: shared/src/lib/index.ts:4 passed → Delete the re-export.",
  "UNUSED EXPORT: shared/src/lib/index.ts:5 stray → Delete the re-export.",
  "UNUSED EXPORT: shared/src/lib/lazy.ts:3 unwanted → Delete it.",
  "UNUSED EXPORT: shared/src/lib/names.ts:3 nobody → Delete it.",
  "UNUSED EXPORT: shared/src/lib/names.ts:4 inside → Remove the word export.",
  "UNUSED EXPORT: shared/src/lib/names.ts:5 KINDS → Write the type out and delete the constant.",
  "UNUSED EXPORT: shared/src/lib/names.ts:6 onlyTested → Delete it and its test.",
  "UNUSED EXPORT: shared/src/lib/names.ts:10 apart → Delete it.",
  "UNUSED EXPORT: shared/src/lib/shape.ts:3 Other → Delete it.",
  "UNUSED EXPORT: shared/src/lib/space.ts:3 stray → Delete it.",
  "UNUSED EXPORT: shared/src/lib/space.ts:4 missed → Delete it.",
  "UNUSED EXPORT: shared/src/lib/star.ts:3 unstarred → Delete it.",
  "UNUSED FILE: shared/src/lib/mocked.ts → Delete it.",
  "UNUSED FILE: shared/src/lib/orphan.ts → Delete it.",
  "STALE KEEP: shared/src/lib/names.ts read → Delete the entry.",
  "STALE MOCK: shared/src/lib/names.test.ts:4 @/lib/gone → Correct the path or delete the mock.",
];
const fixture = exportProblems(join(app, "lint/fixture-exports"), {
  "shared/src/lib/names.ts kept": "nothing here imports it, on purpose",
  "shared/src/lib/names.ts read": "a route imports it, so the entry is stale",
});
const refused = [...fixture.broken, ...fixture.problems].map((problem) => problem.replace("\n", " → "));
const surprises = [
  ...WRONG.filter((want) => !refused.includes(want)).map((want) => `fixture: expected ${want}, got nothing`),
  ...refused.filter((got) => !WRONG.includes(got)).map((got) => `fixture: expected nothing, got ${got}`),
];

const { broken, problems, count } = exportProblems(app, KEEP);
// A check that cannot read the app says only that: its findings could be false.
const unsure = [...surprises, ...broken];
const failures = unsure.length > 0 ? unsure.map(checkBroken) : problems;
if (failures.length > 0) {
  console.error(failures.join("\n\n"));
  process.exit(1);
}
console.log(`exports: ${count} files, every export and every file is used; ${WRONG.length} wrong fixtures refused, as designed`);
