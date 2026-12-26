// pnpm shot /me/profile out.png — open a route in the running Expo Simulators
// session (started by `pnpm sim`) and save a screenshot of it.

import { resolve } from "node:path";

import { device, exitWith, PairError, readSession } from "./device.mjs";

const [route, output] = process.argv.slice(2);
if (!route?.startsWith("/") || !output) {
  console.error("usage: pnpm shot /route out.png");
  process.exit(1);
}
try {
  const session = readSession();
  if (!session) throw new PairError("NO SIM SESSION", "No simulator session was started here.", "pnpm sim");
  // The driver runs in consumer/, so the path is made absolute from where the
  // command was typed.
  const path = resolve(process.env.INIT_CWD ?? process.cwd(), output);
  const drive = (step, args) => {
    if (!device(args).ok) throw new PairError("SHOT FAILED", `${step} did not finish for ${route}.`, "pnpm sim");
  };
  drive("open", ["open", "com.mesita.consumer", `mesita:/${route}`, "--platform", session.platform]);
  drive("screenshot", ["screenshot", path]);
  console.log(path);
} catch (err) {
  exitWith(err);
}
