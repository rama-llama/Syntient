# Accounts and saved progress: design

Approved by Kar on 2026-12-30. Mockup: "NeuroBridge accounts and saved progress" (four screens).

**Why.** Progress lived only in one browser. Clearing it or switching computers lost everything.

**Goals.** Optional accounts. Progress follows the student. Free to run. As little personal data as possible.
**Not now.** Leaderboards (challenges are graded in the browser, so scores could be faked until a server checks them). ORCID sign-in (needs the Identity Platform upgrade; its free allowance is 50 people a month).
**Would make this a failure.** Requiring an account, losing someone's work, mixing two people's work on a shared computer, or uploading a brain scan.

## Approaches considered

| | For | Against |
|---|---|---|
| **Firebase (chosen)** | Free, sign-in + database + hosting together, doesn't pause when idle | Tied to Google's database |
| Supabase | Standard Postgres, better for reports | Free projects pause after a quiet week; needs its own mail service |
| Progress file to download | No accounts to look after | Nothing syncs |

## How it behaves

1. **Sign in** link on every page. Google, email, GitHub and Microsoft. Each is switched on in `assets/js/account/config.js` once its keys are in Firebase.
2. **13 or older.** Nothing is written to the database until the person confirms. "I'm under 13" deletes the sign-in straight away.
3. **What's saved:** finished challenges, Python lab code, a display name. Workbench files are never uploaded.
4. **First sign-in** copies this browser's progress into the account.
5. **Two copies disagree?** Finished challenges are combined. A reset wins over anything finished before it. For lab code the newest edit wins. If the account already has code and this browser has different code from before sign-in, the account's stays and the other is offered as "Bring back my other version".
6. **Shared computers.** Signing out removes the progress from the browser. One person's work is never merged into another's account.
7. **Offline.** Work stays in the browser and is sent when the connection returns.
8. **Visitors without an account** never load Firebase, except on the sign-in and account pages.

## Where it lives

The live site moves to Firebase Hosting (`neurobridge-36c1b.web.app`), because GitHub says Pages shouldn't be used for sending passwords. Code stays on GitHub. Browsers don't share storage between addresses, so the old site hands finished challenges to the new one in the link (`move.js`). Python lab code is left out of that link on purpose: a link that could plant code in someone's editor would be a security hole.

`accountsAvailable()` keeps sign-in off everywhere except the Firebase addresses, so GitHub Pages and the local workbench behave as before.

## Data

`users/{uid}`: `v`, `ageConfirmed`, `displayName`, `progress {lesson: {challenge: time}}`, `resets {lesson: time}`, `code {lesson: {text, at, previous?}}`, `createdAt`, `updatedAt`. Rules in `firestore.rules`: only the owner can read, write or delete it, and only in this shape.
