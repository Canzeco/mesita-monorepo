import { ConfigPageLayout } from "@/components/admin-ui";
import { getNotifications } from "./actions";
import { NotificationsClient } from "./NotificationsClient";

// Settings › Notifications (MESITA-5728; Genesis L3 and M, point 36): only
// important events send a push, and the admin chooses which.
export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const res = await getNotifications();
  return (
    <ConfigPageLayout
      title="Notifications"
      description="These switches control push on iOS and Android only; Me › Notifications keeps showing every event."
    >
      <NotificationsClient
        initialConfig={res.ok ? res.config : []}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
      />
    </ConfigPageLayout>
  );
}
