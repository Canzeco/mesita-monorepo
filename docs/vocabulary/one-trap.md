# One trap

- **placeId is two wires.** On create (`admin-place-create`) `placeId` is still a Google Place ID. Everywhere `readPlaceIdAlias` reads it, it is the Mesita row UUID. Never run a create body through `readPlaceIdAlias`.
