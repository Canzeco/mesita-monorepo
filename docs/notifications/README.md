# Notifications

Notifications are how Mesita tells a person that something happened without their asking: the place confirmed their table, their credits arrived, their bill is paid, a guest bid on their place. There is one account per person, so a guest and a place owner hear through the same channels.

The mental model is **a row first, a push second**. Almost every notice is a row in `consumer_notifications`, listed on the phone under **Me › Notifications**. Writing the row is the event's own job, done by the code that changed the state (often in the same database transaction). Then the row is handed to the one push sender, `_shared/notifications/push.ts`, which asks the admin console's switch for that event type, sends it to each of the person's phones through Expo in their language, and makes sure each row is pushed at most once. A phone that registers later catches up on the last day's rows. The list always shows every row; the switches decide only whether the phone buzzes. The one exception is the bid alert to a place's team: a push with no row.

Other channels are small. Voice calls about a reservation are the [voice agent](../voice-agent/README.md)'s (it calls places, never a guest). Email carries two live notices: a team invite and the owner's credit-line decision. Text messages carry only sign-in codes ([Sign-in](../sign-in/README.md)). Nothing sends WhatsApp. Live screens update through [Realtime](../realtime/README.md), which also lights the unread bubble.

## Topics

- [What Mesita sends](what-mesita-sends.md)
- [Me › Notifications](me-notifications.md)
- [Notifications and push](notifications-and-push.md)
- [The switches](switches.md)
- [A place's notification to its card holders](place-notices.md), built and switched off
