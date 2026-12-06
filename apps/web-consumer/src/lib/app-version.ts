// ONE SOURCE FOR THE VERSION (MESITA-1641, MESITA-6073). It is the short form
// of the deployed build's commit sha, the same NEXT_PUBLIC_BUILD_SHA that
// next.config.ts bakes in and DeploymentWatcher and /api/version compare, so
// Settings names the build the person is actually running, not a hand-typed
// number that drifts every release. Locally it reads "dev".
export const APP_VERSION = (
  process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev"
).slice(0, 7);
