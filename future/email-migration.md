# Email migration to mesita.ai

**State: designed, not done.** It is a job for a person in Google's admin page, not code.

## What it is

The founder's address lives on the canzeco.com domain. The plan is to rename that account to the mesita.ai domain, so **mesita.ai becomes the real main address**.

It is a rename, not a move. Nothing is copied and nothing is lost: Gmail, Drive and Calendar stay in the same account and come along. The old address keeps working as an alias, so no message bounces.

## Why do it

People who write to Mesita should see Mesita. One company name on the address, the website and the app is easier to trust.

## What exists today

- The account is on Google Workspace, with canzeco.com as its main domain.
- The mesita.ai domain is in use for the website and the apps.
- Code and settings that name an address or a domain are a separate matter from this rename. See the risks.

## Who does it

The account's owner, signed in as administrator. An agent cannot do it: it needs the owner's own sign-in, and each service's password.

## The steps

### 1. Add the new domain

1. In admin.google.com, add mesita.ai as a **secondary domain**.
2. Prove it is yours with the DNS record Google gives.
3. Add Google's mail records for it: MX, SPF, DKIM and DMARC.

Change only the mail records. The website's own records on the same domain must stay as they are.

### 2. Check that mail works

Send and receive with a test address on mesita.ai before touching the main account. Check that mail sent from it does not land in spam.

### 3. Rename

1. Make mesita.ai the **primary domain**.
2. Rename the user to the new address.
3. Check that the old address is listed as an alias.

Google can take up to 24 hours.

### 4. Settle in

1. Sign in again on every device.
2. Set the mesita.ai address as the default "Send mail as" in Gmail.

### 5. Change the login everywhere else

Every tool that uses the old address to sign in keeps the old name until it is changed there. Go through them one at a time:

- where the code, the database and the websites run;
- payments and banks;
- the app stores;
- domains;
- phone, voice and AI services;
- social networks;
- everything else in the password manager.

For each one: change the address, confirm it from the new inbox, sign out and sign in again. Do payments and domains first, calmly, and one per sitting.

**This list stays generic on purpose.** The repo is public, so the real list of accounts belongs in the owner's private notes.

### 6. Tell people

Tell the contacts who write often. Keep the old alias until nothing important arrives there.

## Risks, and how to avoid them

- **"Continue with Google".** A service that signs in with Google may know the account by its address. After the rename it can treat the person as someone new. Before step 3, make sure each important service has a second way in.
- **Mesita itself.** Staff access to Admin and a place's ownership in Mesita Business are tied to a Google sign-in and its email ([Admins](../docs/admins/README.md), [Managers](../docs/managers/README.md)). Check how the new address is let in **before** the rename, or the founder could be locked out of Mesita's own console.
- **Mail Mesita sends.** The product sends a few emails, such as team invites. If they leave from mesita.ai through another service, the SPF and DKIM records must allow both that service and Google.
- **Spam.** A domain that starts sending mail with a missing record lands in spam. Step 2 exists for this.
- **The old domain must stay paid.** If canzeco.com expires, the alias dies, and whoever buys it could receive that mail.

## Why it waits

Nothing depends on it. It takes a quiet day, and a mistake in the week of a launch would be costly.

## When to do it

On a calm day, away from a release, with the owner at a computer and the phone at hand for codes.

## How to know it is done

- A message to the new address arrives, and a reply leaves from it.
- A message to the old address arrives too.
- Every service in the private list opens with the new address.
- Admin and Mesita Business open with the new address.

## Open questions

- Does anyone else have an account on canzeco.com that should move too?
- Does canzeco.com keep a life of its own as the company's domain?
- Which shared addresses does Mesita want on mesita.ai, for support or for legal notices?
