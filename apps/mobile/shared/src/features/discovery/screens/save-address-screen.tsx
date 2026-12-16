import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View } from "react-native";

import { colors } from "@/theme";

import { MONTERREY } from "../cities";
import { SaveAddress } from "../components/save-address";
import { useChooseLocation } from "../use-choose-location";

/** SAVE AN ADDRESS, ITS OWN PAGE (MESITA-6940): opened from the Location
 *  page's Saved addresses card. A saved address becomes the place Home looks
 *  from, and the guest goes back to where they opened Location. */
export function SaveAddressScreen({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const { location, pickSaved } = useChooseLocation();
  return (
    <View style={{ flex: 1, paddingBottom: insets.bottom, backgroundColor: colors.paper }}>
      <SaveAddress
        origin={location ?? MONTERREY}
        onSaved={(a) => {
          pickSaved(a);
          onDone();
        }}
      />
    </View>
  );
}
