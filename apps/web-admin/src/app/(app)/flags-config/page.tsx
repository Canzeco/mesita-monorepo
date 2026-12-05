import { ConfigPageLayout } from "@/components/admin-ui";
import { getFlags } from "./actions";
import { FlagsConfigClient } from "./FlagsConfigClient";

// Flags (MESITA-5537): there is only production, so unfinished work ships
// dark behind a flag and is turned on here.
export const dynamic = "force-dynamic";

export default async function FlagsConfigPage() {
  const res = await getFlags();
  return (
    <ConfigPageLayout title="Flags" description="Unfinished work ships dark. Turn it on here when it is ready.">
      <FlagsConfigClient
        initialConfig={res.ok ? res.config : []}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
      />
    </ConfigPageLayout>
  );
}
