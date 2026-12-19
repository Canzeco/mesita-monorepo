// A Deno module the tests read from `supabase/` (monitor.test.ts reads
// _shared/wallet/checkout-copy.ts) may import its types by a `jsr:` name, which
// tsc cannot resolve. This maps that name to the same package from npm
// (MESITA-7453: MESITA-7449 added the import and the typecheck broke on main).
declare module "jsr:@supabase/supabase-js@2" {
  export type { SupabaseClient } from "@supabase/supabase-js";
}
