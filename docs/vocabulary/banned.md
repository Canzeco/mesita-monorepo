# Banned

Retired words: on the left the word never to write, on the right what to say now. "Nothing" means the thing is gone, so do not reuse the word for something new. Code identifiers, stored keys and applied migrations that carry an old word keep it; the rule is for copy, docs and new names. The tokens marked *ratchet* fail `scripts/vocabulary-ratchet.ts` (`deno task test:rules`) when they appear in an app's or a function's strings.

## Entities and people

- **unit · venue** *(ratchet)* **· business** (as an entity) → place. "Business" names Mesita Business, and, in the question an owner answers, the name over their places.
- **organization** *(ratchet, outside Mesita Business)* → place, or owner. Organizations were removed (MESITA-7554); a place is its owner's. The idea is kept in [Organizations](../future/organizations.md). The tables went in MESITA-7556; the ratchet spares no app.
- **move** (a place to another person) · **take out** (of an organization) → Transfer · Remove.
- **business console** *(ratchet)* → Mesita Business.
- **user · guest account** *(ratchet)* → consumer (code) / guest (copy). Exempt: an LLM's `role: "user"`, icon names.
- **manager** *(ratchet)*, in copy → owner or editor. The admin page for both is **Managers**.
- **member code** *(ratchet)* → nothing.
- **membership** *(ratchet)* **· partnership · Passport · Diamond · coupon · promo** → nothing. A family's members are the one allowed membership.
- **Class · VIP** → nothing. Every guest is the same.
- **invitado · invitados** (Spanish, for a guest) → comensal, or usuario for another person in the app ([The Spanish the product uses](../languages/spanish-words.md)).

## Screens and labels

- **Inbox · Activity** (as a guest tab or label) → Me › Notifications.
- **About** (as a heading) → Presentation.
- **Save · Saved** (for the heart) → Like · Liked. "Saved" stays for a stored edit or a saved card.
- **Add** (for buying credit) → Buy Credits, on the Pay tab. On the guest web, **Add** is the menu item for adding a place.
- **Prepay Credits** (as a button or tile), and **Prepay** as a tile → Buy Credits. The tile's line "Prepay and get a bonus" stays, and **Prepay** is the button on a place on the web (MESITA-8176).
- **Selected · Mesita Selected** (a place mark) → nothing.
- **Active · Listed** (as place states) → Trading (Google status) · Live.
- **Building · Pulsing · Rebuilding · Built · Disabled** (as place states) → New · Trading (Google status) · Build running · Full (Profile) · Hidden (MESITA-7698; [Place states](state.md)). "Building the profile…" stays as the wait line while a place is added.
- **Enable · Disable** (the buttons on a place) → Show · Hide.
- **Profile States · Place States** (as two lists) → a place's states, by box.
- **status** (for a value Mesita owns) → state. Exempt: a payload Mesita did not author, a ticket's status, database columns.
- **carousel** → row card, row.
- **ambiance** *(ratchet)* → ambience.
- **Offers** (a Mesita Business menu row, for a day under MESITA-8087) → **Partner › Prepaid Vouchers**. **Prepaid · Business** (menu rows until MESITA-8162) → **Partner**; Premier and Settings are rows of their own. The visits card that shared the page is **Loyalty**, a page of its own, hidden while the Rewards capability is off (MESITA-8091). **Rewards**, as the name of that page or its switch in Mesita Business → Loyalty; the product, the capability and the guest's page stay Rewards. **Cards** (the row) → Card. **Prepayments · Visits · Advances · Funding** (Activity sub-pages in Mesita Business) → Vouchers · Bills · Injections (MESITA-8162). A voucher, a visit and the guest's loyalty card keep their words; so do the addresses and keys (`/rewards`, `/activity/vouchers`, `/activity/bills`, `/activity/advances`).

## Enrichment and agents

- **Crenup** *(ratchet)* → Create · Rebuild; the process is the Enricher. Exempt: the `CrenupPage` and `CRENUP_` identifiers.
- **Intake · Intaker** *(ratchet)* → Create · Rebuild / Enricher.
- **Enrich · Deep Enrich · Weak Enrich · Strong Enrich · Requested** (on a screen) → Rebuild. Enrich stays in code and Edge Function names ([Enrichment](../enrichment/README.md)).
- **Agent X · Agent Y** *(ratchet)* → Scout · Resolver.
- **Ojo** *(ratchet)* **· MCP agent** → nothing.
- **Mesi** → Mesita. **Don Memo · Ask AI** → Memo.
- **module** (for a Discovery part) → source. Module means a Restaurant Module only.
- **Lineup** → the pipeline's scoring.

## Premier and plans

- **Official · Boosted · Sponsored · Spotlight · Boost · Promoted** → Premier, also the word on its tag. "official" stays ordinary English for a place's own channels.
- **Business plans** *(ratchet)* → Premier (a place's plan: Free · Premier; Max is retired).
- **Premium · Pro** (as the guest's Plan) → Mesita One. Pro was a place's Premier plan only, now Premier.

## Money

- **reward** → bonus (a voucher's or a bid's extra credit). **Rewards**, capitalised, is the visits card and nothing else ([Rewards](../rewards/README.md)).
- **Cashback** → nothing. No bill earns credit back.
- **Welcome** (a voucher) → nothing.
- **Story · Stories · Story Reward · Post** → nothing, as a thing a guest does or earns: no story earns a stamp today. The solution's name held the word, **Visit & Story Rewards**, from MESITA-8008 until MESITA-8022; it is **Rewards** now ([Products](products.md)).
- **App Payments**, **Mesita Payments** → nothing: no card pays a bill through Mesita (MESITA-8096). Say credits, or outside Mesita.
- **Cash Payments** → Pay Bill.
- **App Prepayments · Mesita Prepayments · Prepayments** → Vouchers / Buy Credits.
- **House Credits** → Credits. **Loyalty Cards**, as a name for the credits themselves → Credits. The **loyalty card** is the place's card in the guest app ([Money](money.md)); the visits card on the web is Rewards.
- **Merchant agreement · Merchant terms** → Partner agreement (Pato, 2026-12-30, MESITA-8151).
- **Credits Agreement**, **Credit Account**, **Commerce account**, **Commerce agreement**, **Merchant account** → Partner account, which an owner opens; what they sign is the Partner agreement, never "contract" (Pato, 2026-12-30, MESITA-8171; Merchant account from MESITA-8035 until then). Mesita Business, the guest apps, the emails and the legal texts still say Merchant account until their own issue. As a place's state on Business › Admin, the row reads Commerce. Stored names keep the old words (`credit_account_terms`, `credit_account_signed`).
- **Credits Limit · Capacity** (alone, for the prepaid one) → Prepaid capacity.
- **Forward capacity · Special capacity** → Growth capacity (MESITA-8056), Mesita Capital's limit. **Forward Sales · Menu Advance** → Mesita Capital (MESITA-7764).

## The waiter and the bill

- **Mesita Visit · Mesita Validate · visit.mesita.ai · check.mesita.ai** *(ratchet)* **· validate.mesita.ai** *(ratchet)* → the waiter page at `service.mesita.ai`.
- **waiter code · place code · six-digit code** → nothing. The waiter scans the guest's QR.
- **Sign · Signed · Verify · Verified** (as a pay step or a bill state) → Receive (the waiter's tap) and Completed (the visit's status).
- **split bill · Split with friends · waiter tab** → nothing. Friends at one table each show their own QR.

## Referrals

- **Referrals · Referidos · referral code · Partners** (the program that paid for bringing places) → nothing: it is gone ([Gone for good](../operations/gone.md)). A **Mesita Partner** is a place that accepts prepayments ([Products](products.md)).
- **Invite to Mesita** → Share.
