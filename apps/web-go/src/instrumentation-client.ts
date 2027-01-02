import { initBotId } from "botid/client/core";

// Vercel BotID, Basic: it marks the posts that can text someone or phone a
// restaurant. The server checks the mark (lib/human.ts). The two lists must
// match: a checked path missing here reads everyone as a robot.
initBotId({
  protect: [
    { path: "/reservations", method: "POST" },
    { path: "/reservations/*", method: "POST" },
  ],
});
