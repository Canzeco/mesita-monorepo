// expect: no-restricted-properties
const Linking = { openURL: (_: string) => null, openSettings: () => null };
// A link out that skips openExternal.
export const open = () => Linking.openURL("https://mesita.ai");
// The phone's settings are not a link: allowed.
export const settings = () => Linking.openSettings();
