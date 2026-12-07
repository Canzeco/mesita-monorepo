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
