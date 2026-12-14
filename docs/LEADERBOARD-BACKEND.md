# Global Study Leaderboard — Backend Requirements

PulseLife is currently **100% offline and local-first**: there are no user accounts, no runtime network calls, no analytics, and no remote storage. Because of that rule, PulseLife does **not** include a global "top focused users" leaderboard, and instead provides an offline, self-reported Friends Comparison via `PLW1:` share codes.

If you decide to add a global leaderboard in a future version, it would require the following architecture, safeguards, and compliance work:

## 1. Authentication & Accounts
- **User identity:** Sign in with Apple (required on iOS if any third-party sign-in is offered), Google Sign-In, or email/passkey auth.
- **Session security:** Short-lived signed tokens (JWT or opaque session tokens), per-user rate limiting, and device/session revocation.
- **Display names:** Separate public handle/display name from account email/ID so PII is never exposed on leaderboard reads.

## 2. Explicit Opt-In
- Participation must be **opt-in** (off by default).
- Clearly explain to the user before enabling:
  - What is uploaded (e.g., display name, weekly focus minutes, current streak, average focus score).
  - Who can see it (global or cohort leaderboard).
  - That they can opt out at any time and remove their row from public view.

## 3. Aggregates-Only Payload
- Never upload raw session logs, session notes, app-usage/interruption history, or private subject names.
- Upload only weekly aggregate rollups:
  - `user_id` (internal) / `public_handle`
  - `week_of` (ISO Monday date)
  - `week_min`
  - `streak`
  - `avg_focus_score`
  - `updated_at`

## 4. Anti-Cheat & Plausibility Limits
- Even with client-side session timers, a determined user can tamper with local clocks or API requests.
- Server-side validation must enforce hard bounds:
  - `0 <= week_min <= 10080` (and practical daily/weekly caps such as `<= 16 hours/day` or `6720 min/week` for ranked boards).
  - `0 <= avg_focus_score <= 100`.
  - Monotonic/delta checks to reject sudden impossible jumps (e.g., +20 hours in 5 minutes of wall-clock time).
  - Rate-limited rollup submissions (e.g., at most once every 15 minutes).

## 5. Moderation & Abuse Prevention
- Display-name validation (length limits, character allowlist, profanity/reserved-word filter).
- Report/hide mechanism for offensive display names if the leaderboard is public.

## 6. Privacy Policy & Account Deletion
- **Privacy Policy:** Hosted public URL linked in the app and in App Store Connect / Google Play Console Data Safety forms.
- **Data Deletion:**
  - In-app **"Delete account & leaderboard data"** flow (required by Apple App Store Review Guidelines 5.1.1(v) and Google Play Account Deletion policy).
  - Immediate removal from public leaderboard queries and hard deletion of server-side user/rollup records within a documented retention window.
