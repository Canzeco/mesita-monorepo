import { act, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { callEdge } from "@/lib/edge";
import { plain } from "@/lib/storage";

import { usePlaceT } from "./place-catalog";
import { followTexts } from "./served-texts";
import { useT } from "./useT";

// The words come at run time, so no build sees a blank or a screen that keeps
// the old ones (MESITA-7423).

jest.mock("@/lib/edge", () => ({ callEdge: jest.fn() }));
const call = callEdge as jest.Mock;

function Words() {
  const t = useT();
  const pt = usePlaceT();
  return <Text>{`${t("pay.payBill")} · ${pt("loadingPlace")}`}</Text>;
}

const texts = (payBill: string, loadingPlace: string) => ({
  phone: { en: { "pay.payBill": payBill }, "es-MX": {} },
  place: { en: { loadingPlace }, "es-MX": {} },
});

test("the kept words show with no connection, then the backend's new ones", async () => {
  await plain.set("texts", JSON.stringify({ version: "1", texts: texts("Pay the bill", "One moment") }));
  let answer: (a: unknown) => void = () => {};
  call.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await render(<Words />);
  expect(screen.getByText("Pay Bill · Loading place")).toBeTruthy();

  let stop = () => {};
  await act(async () => {
    stop = followTexts();
  });
  expect(screen.getByText("Pay the bill · One moment")).toBeTruthy();
  expect(call.mock.calls[0][1]).toEqual({ app: "phone", version: "1" });

  await act(async () => answer({ version: "2", texts: texts("Settle up", "") }));
  expect(screen.getByText("Settle up · Loading place")).toBeTruthy();
  expect(JSON.parse((await plain.get("texts")) ?? "").version).toBe("2");
  stop();
}, 20_000);
