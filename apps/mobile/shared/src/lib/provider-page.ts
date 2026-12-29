import * as WebBrowser from "expo-web-browser";

/** What a provider's page answered: the address it came back to, and the path
 *  the guest was on the way to. */
export type ProviderReturn = { url: string; target: string | null };

/** Open a provider's sign-in in the system's browser sheet; the address it
 *  came back to, or null when the guest closed it. */
export async function askProvider(url: string, back: string, target: string | null): Promise<ProviderReturn | null> {
  const result = await WebBrowser.openAuthSessionAsync(url, back);
  return result.type === "success" ? { url: result.url, target } : null;
}

/** The address the app was opened at: a browser's alone. A phone's links come
 *  through +native-intent. */
export const openedAt = (): string | null => null;

/** The answer this start of the app came back with: a browser's alone. */
export function providerReturn(): ProviderReturn | null {
  return null;
}
