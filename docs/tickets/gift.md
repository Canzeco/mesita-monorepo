# 3. Gift (sending credits to a friend)

```mermaid
flowchart LR
  SEND["1 Send: credit leaves the sender"] --> SENT["SENT: no friend has taken it yet"]
  SENT -->|"the friend takes it"| RECEIVED["RECEIVED: the friend has the credit; the line says Ready in 1 hr while it lands"]
  SENT -->|"the sender takes it back"| BACK["TAKEN BACK"]
```

| Status | Colour | When |
| --- | --- | --- |
| Sent | Amber | Sent, no friend took it yet; the sender can take it back |
| Received | Green | Taken while the receiver's credit is still landing: the row's grey line says "Ready in 1 hr"; a gift has no hold status |
| Received | Green | The friend has the credit |
| Taken back | Grey | The sender took it back; the credit returned to them |

A guest keeps at most `GIFT_MAX_OPEN` (10, `_shared/wallet/gift.ts`) Sent links at one place. One more send answers 409 `too_many_open` with `max_open`, and the phone's refusal names that number ("You have {{max}} links waiting here. Take one back first."), never one of its own (MESITA-6060). An answer without `max_open` reads "too many links" instead.

**On the web** (`mesita.ai/g/<token>`, behind `GUEST_WEB`, MESITA-6439) a gift link is a read-only card: **Sent** for an open link, with Get the app to take it, and **Received** for a taken one. Taken back is not shown: `consumer-gift-preview-get` answers a taken-back link with the same 404 `gone` as an unknown key, so the web reads "That link isn't here.", with no amount, exactly as for a link that never existed (Docs › Apps › C, Shared links).
