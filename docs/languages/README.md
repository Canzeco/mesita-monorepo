# Languages

Mesita reads in three languages: English (`en`), Mexican Spanish (`es-MX`) and Brazilian Portuguese (`pt-BR`). English is the base. Every sentence is written in English first, and English is the fallback for any key a translation lacks. The three codes are the same everywhere: the phone app, the guest web, the Business Console, the waiter page, the place screen package, the push sentences on the server, and the database columns that store a choice (`consumers.locale`, `consumer_push_tokens.locale`, each held to those three by a CHECK).

The house style is deliberate Spanglish. Only explanations and longer text are translated. Navigation, buttons, product names and ticket statuses stay the same English word in every language: a Spanish guest taps **Pay Bill** and reads "Muéstrale esta pantalla a tu mesero". The list of words that stay English is the **glossary**, `assets/i18n/glossary.json`, and a required CI check (`deno task check-glossary`) fails any translation that changes one.

Each app picks its language its own way. Apps with an account remember a choice (the guest's `consumers.locale`, the owner's `mesita_business_lang` cookie); apps without one (the guest web, the waiter page) follow the browser. Two feature flags gate translation in the signed-in apps: `guest_language` (on) for the guest app and its pushes, `business_language` (off) for the Business Console. Admin is English only. Edge Functions never read a request's language: they answer in English with a stable `code`, and the client turns the code into its own sentence. The exceptions are pushes, which the server writes in each device's language, and a few config-held legal lines the server sends in several languages at once.

## Topics

- [How each app picks its language](choosing-the-language.md)
- [Where the words live](catalogs.md)
- [The glossary: words that stay English](glossary.md)
- [The server's language: refusals, pushes, legal lines](server-language.md)
- [The Spanish the product uses](spanish-words.md)
