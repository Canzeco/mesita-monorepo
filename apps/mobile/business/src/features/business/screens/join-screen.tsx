import { joinHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { WebStub } from "../components/page-head";

/** JOIN (the web's /join/<id>, MESITA-6944): a team invite's link. The
 *  identity read already takes this person's open invites; the invite's own
 *  answer (joined, another account, ended) comes with the Places catch-up
 *  (MESITA-7584). */
export function JoinScreen({ inviteId }: { inviteId: string }) {
  const t = useBusinessT(useBusinessIdentity().data?.flags.business_language === true);
  return <WebStub title={t("claim.label.joinATeam")} path={joinHref(inviteId)} />;
}
