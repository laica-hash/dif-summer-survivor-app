# Summer Survivor — Dance It Forward

Member app for the Summer Survivor challenge (Mon 21 Dec 2026 – Wed 27 Jan 2027).

- `/` — members (dark "theatre" look shared with the DIF pipeline dashboard): sign in, register (2027 membership, singlet size, price lock), star map, Survivor Chat, leaderboard
- `/staff.html` — team only (white): tick attendance, missions, sizes, registrations, class details, chat moderation

## Look and feel

- Logo: `public/img/dif-logo.png` (header, staff tile) and `public/img/dif-logo-animated.svg` (sign-in screen and the opening intro, once per visit, tap to skip). Both come from the DIF pipeline dashboard's `assets/`.
- Lighting (drifting glow, film grain, cursor spotlight, tap glow on phones, confetti/sparkles): `src/fx.js` + the "lighting" block in `public/styles.css`. All of it switches off for people who set "reduce motion".
- Phones get an app-style tab bar at the bottom; desktop gets a pinned pill bar at the top.

## Engagement features

- **Who's dancing tonight:** a card on the star map for the next class day: countdown to class (read from that day's class time), faces of who's coming and an "I'm coming" button. RSVPs are stored in Blobs under `rsvp/<day>`; staff see the list at the top of **Tick attendance**.
- **Constellation star map:** each week is a little night sky (`src/sky.js`), with a name set in `WEEKS[].sky`. Classes are stars, the mission is a lilac sparkle, and dancing consecutive nights lights the gold lines between them. A Sky / List switch keeps the original tile grid, and the choice is remembered on the phone.
- **Summer Wrapped:** a full-screen, tap-through story (`src/wrapped.js`). After each week ends, members get "Week N wrapped". From the final day (27 Jan) they get the whole-summer version, ending in a Survivor certificate. Any slide can be shared as a story image. The numbers come from `recapFor()` in the API.
- **Big moments:** the newest mission arrives as a sealed envelope to tear open. There's a toast when you climb the board ("You passed Mia!"), phone vibration on claims, badges and RSVPs (Android only), and a flickering neon "final night" card on 27 Jan.
- **Staff settings** (staff page → Classes & missions → App settings): an announcement banner shown at the top of every member's app, which members can hide until the message changes; a Dance buddies on/off switch; and a star-map name for each week.
- **Dance buddies (off by default):** members never see it until staff tick **Dance buddies** in App settings, or `SURVIVOR_BUDDIES` = `true` is added in Netlify → Environment variables. While it's off, the buddy card, 👯 marks, Dynamic Duo badge and `/api/buddy` are all hidden. When it's on, members pair up (ask → accept) from the buddy card. Nights both of you confirm get a 👯 on the star map. Five of them unlock the Dynamic Duo badge, and the buddy card shows when your buddy has said they're coming. Pairings live on the member record (`buddy`, `buddyIn`, `buddyOut`); the API route is `POST /api/buddy`.
- **Badges & streaks:** 10 badges (11 with dance buddies on), defined in `BADGES` in `shared/season.js` (rules in `earnedBadges`). They count confirmed classes only. Once earned, a badge is kept on the member record (`badges`). The rarer ones (On Fire, Mission Master, Bonus Hunter, Hype Machine, Cheer Squad, Dynamic Duo) post to the chat automatically; the rest unlock quietly so a whole class doesn't flood it at once. The streak counts class nights in a row, ticked ones included.
- **Share my summer:** builds a 1080×1920 story image in the browser (`src/story.js`) and opens the phone's share sheet, or saves the image.
- **Crew goal + rival nudge:** the leaderboard shows the whole crew's total stars against the next 100-star milestone; the progress card says who's just ahead ("3 stars behind Mia for #3").
- **Home screen app:** `public/manifest.webmanifest` + `img/icon-*.png` (the round neon badge logo). Phones get a tip on the star map that can be dismissed.

## Survivor Chat

- Registered members (and staff) can post (280 characters), react (🔥 👏 💃 ⭐ ❤️) and delete their own posts. Staff can delete any post from the **Survivor Chat** tab on the staff page; staff posts carry a **Studio** badge.
- Automatic posts: a member registering, a weekly mission ticked off, and a member reaching 20 stars (each announced once).
- The current week's mission is pinned at the top of the chat. For a chat mission ("post encouragement in the chat"), staff tick it off in **Tick attendance** as usual.
- Stored in Blobs under `chat/feed` (last 300 posts). The app refreshes every 10 seconds while the chat is open, every 45 seconds otherwise (for the unread badge).

Hosted on Netlify (Identity for logins, Blobs for data, one function at `/api/*`).

## Going live (one-time)

1. **Netlify → Add new project → Import an existing project → GitHub →** pick this repo.
   Build settings fill in from `netlify.toml` (build: `npm run build`, publish: `public`). Deploy.
2. **Project configuration → Environment variables:** add `SURVIVOR_TEST_MODE` = `true` while testing
   (unlocks every week and lets you tick any day). **Delete it before 21 December.**
   Dance buddies are switched on and off from the staff page (App settings), so no variable is needed.
3. **Identity:** Project → Identity → Enable Identity.
   - Registration preferences → **Invite only**
   - Invite yourself, accept the email, then on your user set **Role: `staff`**. Log out and back in.
4. Invite members by email (Identity → Invite users). Each person in a couple gets their own invite.

## Key dates (in `shared/season.js` and `netlify/functions/api.mjs`)

- Registration + price lock close: end of Sun 20 Dec 2026 (`REG_DEADLINE`)
- Weeks unlock one at a time at midnight Sydney time on their Monday (week 1 on Mon 21 Dec). Before that, members see every week locked with a countdown.
- Star values, bonus days and missions: `shared/season.js`
- 2027 memberships and prices: `PLANS` in `netlify/functions/api.mjs`

Any push to `main` redeploys automatically. Member data is not affected by redeploys.
