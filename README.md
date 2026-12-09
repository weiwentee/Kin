# Kin

Kin keeps the family, the domestic helper and the doctor on the same page about one senior's care, across languages. Built for HackRift 2026.

**Live demo:** https://kin-ashen.vercel.app (synthetic data only)

## The loop

1. **Set up (family, English):** photograph a medicine label. Kin drafts the medicine, dose and times; the family ticks every line before anything is saved.
2. **Daily care (helper, Bahasa Indonesia):** the helper sees today's list in her language, confirms each dose with a tap or a photo, and leaves voice notes in Bahasa Indonesia. The family reads them in English, with her original words underneath.
3. **Visit prep (family):** a one-page summary of the week plus questions for the doctor. Every line has chips that open the note, dose log or label it came from.

"Did she take it?" is answered from the dose log by plain code, not AI.

**Also in the app:**
- **Visits calendar:** the family says or types a visit ("physio coming to the house next Tuesday at 3pm"); Kin fills in the details to check. A month view shows visits and the helper's rest days. The helper sees upcoming visits in Bahasa Indonesia and can have them read aloud.
- **Supplies:** medicines, the inhaler, diapers, milk powder and anything else that runs out. Medicines on the schedule count down by themselves when a dose is ticked (a database trigger, so it can't be skipped; un-ticking puts it back). The helper logs the rest with one tap, counts what's left, or taps "running low". Kin shows days left and the run-out date (from the schedule, the helper's logs, or the family's estimate), and makes a month's shopping list to share in English or Bahasa Indonesia. Plain code, no AI.
- **Health profile:** allergies, conditions, past operations and the care team, filled in by scanning a document or typing. Allergies show on the family's home screen; the helper sees allergies and conditions in Bahasa Indonesia; documents are family-only. Follow-up visits from a document can go straight onto the calendar.
- **Voices for Ah Ma:** a grandchild records a short hello. When the helper ticks the last dose of the morning (or midday, afternoon, night), one message plays on her phone for Ah Ma. They take turns, and the family sees when each was last played.

The family can change, stop or restart a medicine on the Medicines screen. A change saves a new version and stops the old one, and helper notes can't be edited, so the history behind every summary line stays intact.

## AI services used

All AI runs on the server (`api/`, Vercel functions) through **Google Gemini** (Flash, with a lighter Flash-Lite fallback). The key never reaches the browser.

| Function | What it does | Safety design |
|---|---|---|
| `POST /api/extract-label` | Label photo → medicine, strength, dose, meal/time slots | Copies the label only; unreadable fields stay empty and are flagged; never picks clock times; the family confirms every line |
| `POST /api/translate` | Indonesian voice note → transcript + English; English instructions → Indonesian | Faithful translation only; unclear words become `[unclear]`; original always shown beside the translation |
| `POST /api/parse-appointment` | A visit typed or spoken by the family → who, date, time, place, plus the Indonesian wording for the helper | Fills only what was said; the year is worked out by code; unclear fields are flagged; the family ticks "I've checked" before saving |
| `POST /api/extract-document` | Photo or PDF of a health document → type, date, a short summary, allergies / conditions / operations / care team (with Indonesian wording), follow-up visits | Copies only what is written; never infers a condition from a medicine or a result; code removes ID and phone numbers even if the AI copies one; the family ticks every line; the photo is not kept unless the family asks |
| `POST /api/summarise` | A week of medicines, doses and notes → summary lines and doctor questions | Every line must cite real record IDs; code drops any line that doesn't and reports how many it dropped; no diagnosis or dose advice |

Prompts live in the `api/` files. Kin organises, translates and prepares questions. It never diagnoses, changes doses or confirms a pill is right.

## Tech

React 19 + Vite (mobile web app) · Supabase (Postgres with row-level security, private storage, realtime, login) · Vercel (hosting + AI functions) · Gemini.

## Run it locally

You need **Node.js 22 or newer** and Git.

```bash
git clone https://github.com/weiwentee/kin.git
cd kin
npm ci
```

Create `.env.local` next to `package.json` (it is git-ignored):

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
AI_API_KEY=your-gemini-key
```

Only `VITE_` variables reach the browser. Never prefix the Gemini key with `VITE_`.

```bash
npm run dev          # app only: http://localhost:5173 (no AI functions)
npx vercel dev       # app + AI functions: http://localhost:3000
```

On Windows PowerShell, if `npm` is blocked, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

Testing tips: add `?anytime` to the helper page (`/helper?anytime`) to tick doses at any hour in development. Voice recording needs `https` or `localhost`, so test it on a phone with a Vercel preview link. AI test pages: `/dev/label-test.html`, `/dev/translate-test.html`, `/dev/summary-test.html`.

## Database (new Supabase project only)

In Supabase > SQL Editor, run in order:

1. `supabase/migrations/001_schema.sql` (tables, row-level security, private buckets)
2. `supabase/migrations/002_storage_limits.sql`
3. `supabase/migrations/003_realtime.sql`
4. `supabase/migrations/004_realtime_notes.sql`
5. `supabase/migrations/005_medicine_stopped_at.sql`
6. `supabase/migrations/006_appointments.sql` (visits calendar)
7. `supabase/migrations/007_privacy_and_rest_day.sql` (keep-for setting, access log, helper's rest day)
8. `supabase/migrations/008_family_corrects_doses.sql` (family can correct a dose record, e.g. on the helper's rest day)
9. `supabase/migrations/009_family_voice.sql` (grandkid voice messages: tables and a private `family-voice` bucket)
10. `supabase/migrations/010_supplies.sql` (supplies: stock, history, and the trigger that counts down medicines when a dose is ticked)
11. `supabase/migrations/011_health_profile.sql` (health profile and scanned documents: a private, family-only `health-docs` bucket)

Then create `family.demo@example.com` and `helper.demo@example.com` under Authentication > Users (tick Auto Confirm) and run `supabase/seed/seed_demo.sql` for the synthetic demo week, then `supabase/seed/seed_demo_extras.sql` for demo supplies and a health profile. Run the extras file again before each rehearsal: it resets the stock to the demo's starting numbers.

## Privacy and data

- **Synthetic data only.** "Ah Ma" and "Siti" are made up. No real records, labels or names.
- Row-level security: each account sees only its own senior's care circle. Storage buckets are private; files open through 5-minute links.
- Photos are redrawn before upload, which strips hidden location data.
- Day-to-day records (notes, dose records, photos, voice notes) are kept only as long as the family chooses: 7, 14 or 30 days. Supply history is kept 30 days.
- The health profile keeps short facts the family has checked (allergies, conditions, past operations, care team), not whole medical records. A scanned document's photo is kept only if the family ticks "keep a copy"; the helper sees allergies and conditions but never the documents.
- Never stored: ID numbers (NRIC/FIN), addresses, phone numbers, batch numbers.
- Health records (HealthHub) are shown only as a labelled concept. Kin does not connect to them.

## Project layout

```
api/          AI functions (Gemini), prompts included
src/pages/    Screens: Login, FamilyHome, Setup, Medicines, Supplies, Calendar, Health, HealthScan, Messages, Visit, Privacy,
              HelperHome, HelperNote, HelperSupplies
src/components/  TopBar (back button), TabBar, Sheet (closes on the phone's Back), Icon, DoseCard, AskKin, GrandkidSheet,
                 UpcomingVisits, VisitBits, Guards
src/lib/      Supabase client, auth, dates, dose logic, AI calls, language switch, voice recorder, grandkid messages,
              supplies (forecasts), health profile
supabase/     Database migrations and synthetic seed data
public/dev/   Developer test pages for the AI functions
```

## Try it yourself

Open https://kin-ashen.vercel.app on your phone (or a narrow browser window). There are two demo accounts, one for each side of the app:

| Role | Email | Password |
|---|---|---|
| Family (English) | Demo Email: "family.demo@example.com" | Password: "password" |
| Helper (Bahasa Indonesia) | Demo Email: "helper.demo@example.com" | Password: "password" |

Best way to test: log in as the helper on one device and as the family on another. Tap "Sudah diminum" as the helper and watch the family screen update. Leave a voice note in Indonesian (or English) and see it come through translated. Then open the visit summary as the family and tap a source chip.

Everything in these accounts is made-up demo data.
