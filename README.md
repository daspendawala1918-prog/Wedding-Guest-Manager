# Wedding Guest Manager — Darsh & Kaveri (groom side)

A small web app for the family to manage the guest list together: groups and subgroups, invited and expected counts, RSVPs, invitations, hotel and home stays, return gifts, event counts and a review queue for merging the old lists.

- **Front end:** plain HTML, CSS and JavaScript in this folder. There is no build step, and Netlify serves the files as they are.
- **Data:** Supabase (Postgres).
- **Access:** one shared family passcode, checked by the database on every request. Each person types their name once, and every change is logged under that name. The passcode is stored only in Supabase, never in this repository. To change it, run this in the Supabase SQL Editor: `update public.app_settings set family_passcode = 'new-code-here' where id = 1;`. Everyone will then need to enter the new passcode.
- **Guest data is never stored in this repository.** It lives only in Supabase. `js/demo-data.js` holds made-up names for demo mode.

## One-time setup

### 1. Supabase: create the tables
1. Open your Supabase project, then go to **SQL Editor → New query**.
2. Paste the contents of `supabase/schema.sql`.
3. At the bottom, remove the `--` from the line that starts with `insert into public.members`, and put in your own email and name. This makes you the first admin.
4. Click **Run**.

### 2. Supabase: load the guest list
1. Go to **SQL Editor → New query** again.
2. Paste the contents of `guest_import_PRIVATE.sql`. This file was shared in the chat; it is not in this repository.
3. Click **Run**. It loads 584 entries: 461 Active, 118 To review and 5 On hold.

### 3. (Optional, not used now) Email sign-in settings
1. Go to **Authentication → URL Configuration**.
2. Set **Site URL** to your Netlify address, for example `https://your-site.netlify.app`, and add the same address under **Redirect URLs**.
3. Optional: if you also want sign-in by typed code, go to **Authentication → Email Templates → Magic Link** and add `Your code: {{ .Token }}` to the email.

### 4. Connect the app to Supabase
1. In Supabase, go to **Project Settings → API**.
2. Copy the **Project URL** and the **anon / publishable key** into `js/config.js`.
3. Both values are safe to publish, because the database rules block anyone who is not on the members list.
4. Never put the `service_role` / secret key anywhere in this repository.

### 5. Netlify
1. Go to **Add new site → Import an existing project → GitHub**, and pick this repository.
2. Leave the build command empty and set the publish directory to `.`. This is already set in `netlify.toml`.
3. Click **Deploy**. Every push to `main` redeploys automatically.

## Database updates
Run each file in `supabase/` once, in order: `schema.sql`, `passcode.sql`, then `2_grid_events_hotels.sql`. The last one adds the per-event invited ticks and the hotels list.

## Using it
- **Home:** totals, stays, gifts, a per-group table and event counts. Only **Active** entries count.
- **Guests (sheet):** a spreadsheet with filters and sorting. Tap a cell to quick-edit it, tap a name for the full form, tick rows to bulk-edit them (for example, set Hotel = Sarovar), and pick which columns show. Cards view is still available.
- **Review:** decide the items left over from merging the Saravni and Manav lists. You can keep, remove, hold, or merge an item into another guest, and confirm or split likely matches.
- **More:** stays, invitations, gifts, groups and subgroups, the hotels list, and Light / Dark / Auto appearance.

## Rules the app follows
- One row is one invitee, household, or deliberately combined group.
- **Expected** left blank means unknown; it never means zero.
- **Not attending** guests stay in invited counts but not in expected counts. **Do not invite** guests count nowhere.
- Gifts are identical for everyone and independent of attendance. Pending gifts are planned minus given, and never negative.
- Event counts are entered by hand and exclude declined rows.

## Development
- Demo mode: open the site with `?demo`, or leave `js/config.js` empty.
- Logic tests: `node --test tests/logic.test.mjs`
