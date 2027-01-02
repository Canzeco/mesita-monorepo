# Likes and views

**Mesita records two things a person does with a place: they like it, or they open it. No guest or visitor ever sees who.** Social, the part that showed members to each other, was removed for the MVP (Pato, 2027-01-02, MESITA-8234; [what it was and how to bring it back](../future/social.md)). This folder keeps its name, because the code and the tables keep theirs.

Three readers are left:

- **The guest sees their own likes:** the heart on a place and the private list in Me › Liked.
- **Anyone sees two totals** on a place's Overview tab, Mesita Views and Mesita Likes. They name nobody.
- **The people who run a place** see who opened and liked it, in Mesita Business, by name only when that guest is Public ([Privacy levels](privacy-levels.md)).

Clients never touch the data. Every read and write goes through an Edge Function, and no member id leaves the server toward a guest.

## Topics

- [The two events](the-two-events.md)
- [Privacy levels](privacy-levels.md)
- [Instagram, for Social](instagram-for-social.md)
- [On the place profile](on-the-place-profile.md)
- [Where the data lives](where-the-data-lives.md)
- [The functions](the-functions.md)
