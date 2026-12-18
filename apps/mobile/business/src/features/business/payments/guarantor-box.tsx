import { useState } from "react";
import { Alert, Share } from "react-native";
import { z } from "zod";

import { Text } from "@/components/text";
import { callBusiness } from "@/lib/edge";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { AccountRow } from "./account-row";
import { guarantorSays, type Guarantor } from "./guarantor";
import { attempt } from "./rules";

// THE GUARANTOR (MESITA-7125, web-business payments/Guarantor): the person who
// signs the Commerce agreement beside the owner, when its text asks for one; null
// until then, and nothing here shows. The owner makes the link and sends it
// from the phone's share sheet. The server answers it once, so this screen
// keeps it while it is open; after that only a new one can be made, and the
// last stops working.

/** The one button, and in Accounts the row around it. */
export function GuarantorBox({ placeId, guarantor, canEdit, refetch, onError, t, lng, setup }: {
  placeId: string;
  guarantor: Guarantor;
  canEdit: boolean;
  refetch: () => Promise<unknown>;
  onError: (message: string | null) => void;
  t: BusinessT;
  lng: string;
  /** Setup draws the button alone; its step says the rest. */
  setup: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function make() {
    setBusy(true);
    onError(null);
    const r = await attempt(callBusiness("business-guarantor-link-create", { place_id: placeId }, z.object({ url: z.string().url() })));
    setBusy(false);
    if (!r.ok) return onError(r.error);
    setUrl(r.data.url);
    void refetch();
    await Share.share({ message: r.data.url }).catch(() => undefined);
  }

  const replace = guarantor.state === "invited" && url === null;
  const press = () => {
    if (url !== null) return void Share.share({ message: url }).catch(() => undefined);
    if (!replace) return void make();
    Alert.alert(t("guarantor.replaceTitle"), t("guarantor.replaceBody"), [
      { text: "Cancel", style: "cancel" },
      { text: "New link", onPress: () => void make() },
    ]);
  };
  const button = guarantor.state === "none" || guarantor.state === "invited" ? <Pill head={setup} primary={!replace} label={replace ? "New link" : "Share link"} disabled={!canEdit || busy} onPress={press} /> : null;
  if (setup) return button;
  return (
    <AccountRow
      label="Guarantor"
      status={guarantor.state === "signed" ? { label: "Signed", tone: "green" } : guarantor.state === "invited" ? { label: "Waiting", tone: "amber" } : { label: "Not signed", tone: "grey" }}
      actions={button}
    >
      <Text role="small">{guarantorSays(guarantor, t, lng)}</Text>
    </AccountRow>
  );
}
