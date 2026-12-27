import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";

import { RESEND_SECONDS } from "../model";
import { sendCode } from "../session";
import { CodeScreen } from "./code-screen";

// Every resend is a text Mesita pays for (MESITA-5987): taps while one is on
// the wire send nothing more, and only a refusal gives the button back.

jest.mock("../session", () => ({ sendCode: jest.fn(), verifyCode: jest.fn() }));
const send = sendCode as jest.Mock;

/** Lets an answered send finish: the preset's promises resolve on the faked
 *  timers, a few turns deep. */
async function settle() {
  for (let i = 0; i < 5; i++) await act(() => jest.advanceTimersByTimeAsync(0));
}

test("taps while a resend is on the wire send one text; a refusal gives the button back", async () => {
  jest.useFakeTimers();
  const view = await render(
    <QueryClientProvider client={new QueryClient()}>
      <CodeScreen phone="+525512345678" onWrongNumber={() => undefined} />
    </QueryClientProvider>,
  );
  const resend = () => view.getByText(/Resend code/i);
  for (let s = 0; s < RESEND_SECONDS; s++) await act(() => jest.advanceTimersByTimeAsync(1000));
  expect(resend().props.children).toMatch(/Didn't get it/);

  let answer!: (refused: Error | null) => void;
  send.mockImplementation(() => new Promise((done) => (answer = done)));
  await fireEvent.press(resend());
  await fireEvent.press(resend());
  await fireEvent.press(resend());
  expect(send).toHaveBeenCalledTimes(1);

  answer(Object.assign(new Error("Error sending confirmation OTP"), { code: "sms_send_failed" }));
  await settle();
  expect(view.getByText(/couldn't send the code/)).toBeTruthy();
  await fireEvent.press(resend());
  expect(send).toHaveBeenCalledTimes(2);

  // A text that went: the wait is back, and the button is off for it.
  answer(null);
  await settle();
  await fireEvent.press(resend());
  expect(send).toHaveBeenCalledTimes(2);
  expect(resend().props.children).toMatch(/Resend code in/);
  jest.useRealTimers();
});
