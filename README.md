# Kin

**Kin keeps the family, the domestic helper and the doctor on the same page about one senior's care, across languages.**

Built in four days for HackRift 2026 by Team Kin.

**Live demo:** https://kin-ashen.vercel.app · mobile web app, open it on a phone · synthetic data only

---

## Why we built it

One of us has a grandmother with several long-term conditions and a long list of medicines. His mom is her main caregiver: she works full-time, coordinates with a domestic helper who mostly speaks Bahasa Indonesia, and has about ten minutes with the doctor to remember everything that happened that week.

Things slip. A missed dose doesn't get mentioned. The helper notices Ah Ma was dizzy after lunch, but there's no easy way to pass that on in English. Nobody is doing anything wrong. The information just doesn't travel well between three people who speak different languages and are rarely in the same room.

Kin gives them one shared place for it.

## How it works

Kin is built around one loop:

1. **Set up (family, English).** Photograph a medicine label. Kin drafts the medicine, strength, dose and timing, and the family ticks every line before anything is saved.
2. **Daily care (helper, Bahasa Indonesia).** The helper sees today's medicines in her language, taps **Sudah diminum** ("taken") for each dose, and leaves voice notes in Indonesian. The family's screen updates straight away, and the family reads her notes in English with her original words underneath.
3. **Visit prep (family).** Kin turns the week into a one-page summary with questions for the doctor. Every line has chips that open the note, dose record or label it came from. Print it or save it as a PDF for the clinic.

"Did she take her morning pills?" is answered from the dose log by plain code, not AI, so the answer is always exactly what was ticked.

### Try it

| Role | Email | Password |
|---|---|---|
| Family (English) | `family.demo@example.com` | Password: "password" |
| Helper (Bahasa Indonesia) | `helper.demo@example.com` | Password: "password" |

For the best demo, sign in as the helper on one phone and as the family on another, then tick a dose and watch the family screen update.

### Also in the app

- **Visits calendar.** The family types or says a visit ("physio coming to the house next Tuesday at 3pm") and Kin fills in the details to check. A month view shows visits and the helper's rest days. The helper sees upcoming visits in Bahasa Indonesia and can have them read aloud by the phone's built-in voice.
- **Supplies.** Medicines, the inhaler, diapers, milk powder and anything else that runs out. Scheduled medicines count down automatically when a dose is ticked, through a database trigger, so it can't be skipped (un-ticking puts the stock back). The helper logs everything else with one tap. Kin shows the days left and the run-out date, and makes a month's shopping list in English or Bahasa Indonesia.
- **Health profile.** Allergies, conditions, past operations and the care team, filled in by scanning a document or typing. Allergies show on the family home screen, and the helper sees allergies and conditions in Bahasa Indonesia. Documents are family-only, and follow-up visits found in a document can go straight onto the calendar.
- **Voices for Ah Ma.** A grandchild records a short hello. When the helper ticks the last dose of a part of the day, one message plays for Ah Ma. Messages take turns, and the family can see when each was last played.
- **Inbox and action points.** The bell collects every helper note, newest first. The **!** lists what needs doing now, such as an overdue dose or a supply running low, and each item links to the page where you fix it.
- **Safe changes.** The family can change, stop or restart a medicine. A change saves a new version and stops the old one, and helper notes can't be edited, so the history behind every summary line stays intact.

## Results

We tested the two AI features the pitch depends on.

| Test | How we ran it | Result |
|---|---|---|
| Label reading | 20 mock labels we printed (L01 to L20), each checked against an answer key for medicine, strength, dose and timing | **80 of 80 fields correct (100%)** |
| Summary grounding | Generated visit summaries from the demo week | Every line shown cites a real record. Our code removes any line that doesn't, and the screen says how many it removed |

These are small tests on mock labels we made ourselves, so they show the approach works rather than how Kin would do on real pharmacy labels. Next we want to test real-world label formats, have a native speaker rate the Indonesian, and time visit prep with caregivers, with and without Kin.

## Where AI does the work

All AI runs on the server (`api/`, Vercel functions) through **Google Gemini**: Flash, with Flash-Lite as a fallback when Flash is busy. The API key never reaches the browser. The prompts are in the `api/` files.

| Function | What it does | Safety design |
|---|---|---|
| `POST /api/extract-label` | Label photo → medicine, strength, dose, meal or time slots | Copies the label only; unreadable fields stay empty and are flagged; never picks clock times; the family confirms every line |
| `POST /api/translate` | Indonesian voice note → transcript + English; English instructions → Indonesian | Faithful translation only; unclear words become `[unclear]`; the original is always shown beside the translation |
| `POST /api/summarise` | A week of medicines, doses and notes → summary lines and doctor questions | Every line must cite real record IDs; code drops any line that doesn't and reports how many; no diagnosis or dose advice |
| `POST /api/parse-appointment` | A visit typed or spoken by the family → who, date, time, place, plus Indonesian wording for the helper | Fills in only what was said; code works out the year; unclear fields are flagged; the family ticks "I've checked" before saving |
| `POST /api/extract-document` | Photo or PDF of a health document → type, date, short summary, allergies, conditions, operations, care team, follow-up visits | Copies only what is written; never infers a condition from a medicine or a result; code strips ID and phone numbers; the family ticks every line; the photo isn't kept unless the family asks |

The schedule, reminders, dose log, supply forecasts and "Did she take it?" are ordinary code. They didn't need AI, so they don't use it.

### How Kin spots what it can't read

With medicines, a confident wrong answer is worse than no answer, so Kin tells you when it isn't sure:

- **Blank, not guessed.** A smudged, cut-off or missing field stays empty and is listed as unreadable. The setup screen highlights those lines for the family to check.
- **Honest confidence.** Each medicine comes back as high or low confidence. Our code, not the AI, forces "low" whenever the name, strength, dose or label text is missing, so a half-read label can never look certain.
- **No invented times.** Labels say "after breakfast", not "8:00am", so Kin records meal slots and the family sets the clock times. "Three times a day" becomes 3, with the slots left for the family to fill in.
- **No dose arithmetic.** For a dose that changes over time, such as a tapering dose, Kin shows the label text and the family sets the schedule by hand.
- **Whose medicine is it?** Kin reads the patient name on the label so the family can catch a box that belongs to someone else.
- **A person always confirms.** Nothing the AI drafts is saved until the family ticks it.

**What Kin will never do:** diagnose, change a dose, or confirm that a pill is right. It organises, translates and prepares questions.

## Privacy and safety

- **Synthetic data only.** "Ah Ma" and "Siti" are made up. No real records, labels or names appear anywhere in the app, the repo or the demo.
- **Row-level security.** Each account sees only its own senior's care circle. Storage buckets are private, and files open through links that expire after 5 minutes.
- **Keep only what's needed this week.** Notes, dose records, photos and voice notes are kept for as long as the family chooses (7, 14 or 30 days). A nightly job (`api/purge.js`, run by Vercel Cron) deletes anything older, and the family can also press "Delete old data now".
- **Never stored:** ID numbers (NRIC/FIN), addresses, phone numbers, batch numbers.
- **Photos are cleaned.** Photos are redrawn before upload, which strips hidden location data.
- **Access log.** Opening a private file or making a summary adds a line to a log that records which file was opened, never its contents. The database lets people add lines but never edit or delete them.
- **Helper vs family.** The helper sees what she needs to give care (schedule, allergies, conditions, visits) but never scanned documents.
- **Health records are a concept only.** There's no public API for HealthHub, and Singapore's Health Information Act sets security requirements for sharing health data. Kin does not connect to national records. It shows the idea only as a labelled concept.

## Architecture

```mermaid
flowchart LR
  F["Family phone<br/>English"] --> App
  H["Helper phone<br/>Bahasa Indonesia"] --> App
  App["React + Vite<br/>mobile web app"] <-->|"data, login, realtime"| SB[("Supabase<br/>Postgres + RLS<br/>private storage")]
  App -->|"photos, voice, text"| API["Vercel functions<br/>api/"]
  API --> G["Google Gemini"]
  Cron["Vercel Cron<br/>nightly"] --> Purge["api/purge"] --> SB
```

**Tech:** React 19 · Vite · React Router · Supabase (Postgres, row-level security, Auth, Storage, Realtime) · Vercel (hosting, serverless functions, Cron) · Google Gemini API

## Run it locally

You need **Node.js 22 or newer** and Git.

```bash
git clone https://github.com/weiwentee/Kin.git
cd Kin
npm ci
cp .env.example .env.local   # then fill it in
```

| Variable | Where it's used | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | Browser | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Browser | Supabase anon (public) key |
| `AI_API_KEY` | Server only | Gemini API key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Used only by `api/purge.js`. It bypasses row-level security, so never expose it |
| `CRON_SECRET` | Server only | Any long random string; Vercel sends it with the nightly clean-up |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_THINKING` | Server only | Optional overrides for the model and thinking settings |

Only `VITE_` variables reach the browser. **Never put `VITE_` in front of a server key.**

```bash
npm run dev          # app only, http://localhost:5173 (no AI functions)
npx vercel dev       # app + AI functions, http://localhost:3000
```

- On Windows PowerShell, if `npm` is blocked, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
- In development, add `?anytime` to the helper page (`/helper?anytime`) to tick doses at any hour.
- Voice recording needs `https` or `localhost`, so test it on a phone with a Vercel preview link.

### Database (new Supabase project)

In Supabase > SQL Editor, run the migrations in order:

| File | Adds |
|---|---|
| `001_schema.sql` | Tables, row-level security, private buckets |
| `002_storage_limits.sql` | File size and type limits |
| `003_realtime.sql`, `004_realtime_notes.sql` | Live updates for doses and notes |
| `005_medicine_stopped_at.sql` | Stopping and restarting medicines |
| `006_appointments.sql` | Visits calendar |
| `007_privacy_and_rest_day.sql` | Keep-for setting, access log, helper's rest day |
| `008_family_corrects_doses.sql` | Family can correct a dose record |
| `009_family_voice.sql` | Grandkid voice messages and the private `family-voice` bucket |
| `010_supplies.sql` | Supplies, history, and the trigger that counts down medicines |
| `011_health_profile.sql` | Health profile and the private, family-only `health-docs` bucket |

Then:

1. Under Authentication > Users, create `family.demo@example.com` and `helper.demo@example.com` (tick Auto Confirm).
2. Run `supabase/seed/seed_demo.sql` to load the synthetic demo week.
3. Run `supabase/seed/seed_demo_extras.sql` to load demo supplies and a health profile.

Run both seed files again before each demo. They reset Ah Ma's week and stock to the starting numbers.

### Deploy

Import the repo into Vercel, add the environment variables above, and deploy. `vercel.json` sends every non-API path to the app and schedules `api/purge` every night at 19:00 UTC (3am Singapore time).

## Project layout

```
api/              AI functions (Gemini, prompts included) and the nightly purge
  _gemini.js        shared Gemini caller with fallback model (not an endpoint)
src/pages/        Family: Login, FamilyHome, Setup, Medicines, Visit, Inbox, Actions,
                  Supplies, Calendar, Health, HealthScan, Messages
                  Helper: HelperHome, HelperNote, HelperSupplies
src/components/   TopBar, TabBar, Sheet, Icon, DoseCard, PeriodChip, AskKin,
                  GrandkidSheet, UpcomingVisits, VisitBits, Guards
src/lib/          Supabase client, auth, language switch, doses, slots, periods, time,
                  AI calls, voice recorder, read-aloud, images, supplies, health profile,
                  grandkid messages, inbox, action points, access log
supabase/         Migrations and synthetic seed data
```

## Limitations

- Tested only on mock labels and synthetic data, not with real families yet.
- Indonesian is the only helper language so far. Hokkien and other dialects many seniors speak aren't supported by mainstream speech AI, so we left them out.
- The demo uses Gemini's free tier, which may use inputs to improve Google's products. That's acceptable only because the data is synthetic. A real deployment would use the paid tier.

## What's next

- **Pill check:** the helper photographs the pills in her hand and Kin flags any that look different from the senior's usual ones. It would only ever flag differences, never say a pill is correct.
- Trials with real caregivers and helpers, a native-speaker rating of the Indonesian, and visit-prep timing tests.
- More helper languages, and testing MERaLiON, Singapore's speech model, for local accents.
- With the patient's consent, and once the Health Information Act's requirements can be met, a connection to national health records.

---

Kin is a hackathon prototype, not a medical device. It organises, translates and prepares questions. Medical decisions stay with the family and the doctor.
