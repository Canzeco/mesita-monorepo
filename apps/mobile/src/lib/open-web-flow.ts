import * as WebBrowser from "expo-web-browser";

/** A web flow's result, so a caller can tell a card was added or a gift was
 *  sent from the guest closing the sheet without doing it. Android answers
 *  "opened" at once (it can't wait for the tab), so it never tells; iPhone
 *  answers when the sheet closes. */
export type WebFlowEnd = WebBrowser.WebBrowserResult["type"] | "failed";

/** Mesita's one door to the web for a flow the app has no native screen for
 *  (MESITA-5112: the gift button and Add loyalty card; MESITA-5113: Offers'
 *  button, with the guest's selection in the URL). It opens the page in the
 *  in-app browser sheet, never the system browser, then refetches on return
 *  with a FEW retries and backoff — bounded, never forever — so the screen
 *  catches up once the web side (a gift sent, a card added, a voucher
 *  bought) lands. `refetch` is never required to resolve; a failure is
 *  swallowed so one bad read never breaks the sheet's return. */
export async function openWebFlow(
  url: string,
  refetch: () => unknown,
  opts: { delaysMs?: readonly number[] } = {},
): Promise<WebFlowEnd> {
  const delaysMs = opts.delaysMs ?? [600, 1500, 3000];
  const end: WebFlowEnd = await WebBrowser.openBrowserAsync(url).then(
    (result) => result.type,
    () => "failed",
  );
  for (const delay of delaysMs) {
    await wait(delay);
    await Promise.resolve(refetch()).catch(() => undefined);
  }
  return end;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
