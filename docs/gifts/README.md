# Gifts

A gift is credit one guest sends to a friend at the same place, as a one-time link. The sender picks an amount of their spendable credit at a place; it leaves their balance at once and they get a short link (`mesita.ai/g/<key>`) to share however they like. The first signed-in guest who opens the link in the app takes the credit, Available at once at that place only. Until someone takes it, the sender can take it back. A gift changes who holds the credit, never what the place owes: it is still the place's debt, spendable only there.

Three things keep gifts safe. Only spendable credit can be sent, less recent card purchases still inside their dispute window, so a guest cannot buy, gift and charge back; and should a refund or a lost dispute still come after the window while the credit sits in an open link, taking the link back pays what the refund could not take first ([Sending credit › Take back](sending-credit.md#take-back)). The link's key is short, so the server stores only a keyed hash of it and caps wrong guesses per hour. And in live mode sending stays off until Mesita turns it on (`money_config.sending_live`), which waits on the lawyer ([Credits › For the lawyer](../credits/for-the-lawyer.md)).

The key words: **send** (the credit leaves the sender), **link** or **key** (the six characters after `/g/`), **take** or **claim** (a friend gets the credit), **take back** (the sender undoes an open link). A gift is a **gift ticket**: Sent, Received or Taken back. Gifts never expire.

A gift is only a link, never a typed code, and is taken only in the app; what the link does with the app and without it is [Links](../links/README.md#a-gift).

## Topics

- [Sending credit](sending-credit.md)
- [Gift links](gift-links.md)
- [The gift ticket](ticket.md)
