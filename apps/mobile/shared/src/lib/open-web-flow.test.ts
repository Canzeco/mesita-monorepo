import * as WebBrowser from "expo-web-browser";

import { openWebFlow } from "@/lib/open-web-flow";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const openBrowserAsync = WebBrowser.openBrowserAsync as jest.Mock;

describe("openWebFlow", () => {
  it("opens the url in the in-app sheet, never the system browser", async () => {
    openBrowserAsync.mockResolvedValue({ type: "opened" });
    await openWebFlow("https://mesita.ai/wallet/place/p1/send", () => undefined, { delaysMs: [] });
    expect(openBrowserAsync).toHaveBeenCalledWith("https://mesita.ai/wallet/place/p1/send");
  });

  it("refetches once per delay, bounded, not forever", async () => {
    openBrowserAsync.mockResolvedValue({ type: "dismiss" });
    const refetch = jest.fn();
    await openWebFlow("https://mesita.ai/wallet/place/p1/send", refetch, { delaysMs: [1, 1, 1] });
    expect(refetch).toHaveBeenCalledTimes(3);
  });

  it("swallows a refetch failure and keeps retrying the rest", async () => {
    openBrowserAsync.mockResolvedValue({ type: "dismiss" });
    const refetch = jest.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);
    await expect(openWebFlow("https://mesita.ai/wallet/place/p1/send", refetch, { delaysMs: [1, 1] })).resolves.toBe("dismiss");
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it("answers failed, and still returns, when the sheet can't open", async () => {
    openBrowserAsync.mockRejectedValue(new Error("no browser"));
    const end = await openWebFlow("https://mesita.ai/wallet/place/p1/send", () => undefined, { delaysMs: [] });
    expect(end).toBe("failed");
  });
});
