# Summer Survivor — Dance It Forward

Member app for the Summer Survivor challenge (Mon 21 Dec 2026 – Wed 27 Jan 2027).

- `/` — members (black): sign in, register (2027 membership, singlet size, price lock), star map, leaderboard
- `/staff.html` — team only (white): tick attendance, missions, sizes, registrations, class details

Hosted on Netlify (Identity for logins, Blobs for data, one function at `/api/*`).

## Going live (one-time)

1. **Netlify → Add new project → Import an existing project → GitHub →** pick this repo.
   Build settings fill in from `netlify.toml` (build: `npm run build`, publish: `public`). Deploy.
2. **Project configuration → Environment variables:** add `SURVIVOR_TEST_MODE` = `true` while testing
   (unlocks every week and lets you tick any day). **Delete it before 21 December.**
3. **Identity:** Project → Identity → Enable Identity.
   - Registration preferences → **Invite only**
   - Invite yourself, accept the email, then on your user set **Role: `staff`**. Log out and back in.
4. Invite members by email (Identity → Invite users). Each person in a couple gets their own invite.

## Key dates (in `shared/season.js` and `netlify/functions/api.mjs`)

- Registration + price lock close: end of Sun 20 Dec 2026 (`REG_DEADLINE`)
- Weeks unlock at midnight Sydney time each Monday; week 1 is always open
- Star values, bonus days and missions: `shared/season.js`
- 2027 memberships and prices: `PLANS` in `netlify/functions/api.mjs`

Any push to `main` redeploys automatically. Member data is not affected by redeploys.
