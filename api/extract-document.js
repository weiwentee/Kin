// POST /api/extract-document
// Sends:   { "image": "<base64>", "mimeType": "image/jpeg" | "application/pdf", "today": "2026-12-08" }
// Returns: {
//   doc_type, title, issued_on, issuer, summary_en, patient_name, confidence, unreadable: [],
//   items:     [{ category, title_en, title_id, detail, since, status }],
//   followups: [{ kind_en, kind_id, date, time, place, note_en, note_id }]
// }
//
// Same safety design as extract-label: Kin COPIES what the document says. It never adds a
// condition the document doesn't name, never reads one into a medicine or a test result, and
// gives no advice. The family ticks every line before it goes into the profile.

import { callGemini, parseJson, handle, HttpError } from "./_gemini.js";

const TYPES = ["discharge", "memo", "referral", "lab", "appointment", "prescription", "other"];
const CATEGORIES = ["allergy", "condition", "procedure", "care_team", "other"];
const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];

const PROMPT = `You read a photo or PDF of a health document for a family caregiving app
(for example a discharge summary, a doctor's memo, a referral letter, a lab report or an appointment card).
Copy the key facts into JSON so the family can check them. You are a careful copier, not a doctor.

Rules:
- Copy ONLY what the document states in words. Never guess, never add anything.
- Never infer a condition from a medicine, a test value or a symptom. If the document lists
  "HbA1c 8.1%" but does not write "diabetes", do NOT add diabetes.
- Do not interpret results, give advice, or say whether anything is good or bad.
- Do NOT copy NRIC or other ID numbers, MRN or case numbers, addresses, phone numbers or emails.
- Medicines are NOT profile items (the family adds medicines by photographing the label).
- If something can't be read clearly, leave it out and name it in "unreadable".

Return ONLY JSON:
{
  "doc_type": one of ${JSON.stringify(TYPES)},
  "title": string,              // short, e.g. "Discharge summary", "Memo from eye clinic"
  "issued_on": string|null,     // YYYY-MM-DD if printed (documents usually write DD/MM/YYYY)
  "issuer": string,             // clinic, hospital or department as printed, e.g. "Polyclinic"; "" if none
  "summary_en": string,         // 1-3 plain sentences of what the document says, no advice
  "patient_name": string,       // the name printed on it, only to warn about the wrong person
  "items": [
    {
      "category": one of ${JSON.stringify(CATEGORIES)},
                                // allergy: drug or food allergies the document names
                                // condition: diagnoses the document names
                                // procedure: operations, procedures or hospital stays it names
                                // care_team: the doctor or clinic in charge, as printed
      "title_en": string,       // e.g. "Penicillin", "Type 2 diabetes", "Cataract surgery, right eye"
      "title_id": string,       // the same in plain Bahasa Indonesia, e.g. "Penisilin", "Diabetes tipe 2"
      "detail": string,         // e.g. reaction "Rash", "Admitted 18-20 Nov"; "" if none
      "since": string,          // when, as written, e.g. "2019", "Nov 2026"; "" if not stated
      "status": "current" or "past"
    }
  ],
  "followups": [                // follow-up appointments the document states
    {
      "kind_en": string, "kind_id": string,   // e.g. "Eye clinic review" / "Kontrol klinik mata"
      "day": number|null, "month": number|null, "year": number|null,
      "time": string|null,      // "HH:MM" 24-hour, only if printed
      "place": "home"|"clinic"|"other"|null,
      "note_en": string, "note_id": string
    }
  ],
  "confidence": "high" or "low",
  "unreadable": array of strings
}
If this is not a health document, return {"doc_type":"other","title":"","items":[],"followups":[],"confidence":"low","unreadable":["document"]}.`;

export default handle(async (body) => {
  const { image, mimeType, today } = body;
  if (typeof image !== "string" || image.length < 100) throw new HttpError(400, "Send the document as base64 in 'image'");
  if (image.length > 6_000_000) throw new HttpError(413, "The file is too big. Take a photo of one page instead");
  if (!FILE_TYPES.includes(mimeType)) throw new HttpError(400, "Send a photo (JPEG, PNG, WebP, HEIC) or a PDF");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today))) throw new HttpError(400, "Send 'today' as YYYY-MM-DD");

  const data = image.includes(",") ? image.split(",").pop() : image;
  const answer = await callGemini([
    { text: `${PROMPT}\n\nToday is ${today}.` },
    { inline_data: { mime_type: mimeType, data } },
  ]);
  return clean(parseJson(answer), today);
});

// Belt and braces: even if the AI copies one by mistake, ID and phone numbers never leave this function.
// NRIC/FIN style (S1234567D), and 8-digit Singapore phone numbers (6xxx xxxx, 8xxx xxxx, 9xxx xxxx).
const ID_NUMBER = /\b[STFGM]\d{7}[A-Z]\b/gi;
const PHONE = /(?:\+?65[\s-]?)?\b[689]\d{3}[\s-]?\d{4}\b/g;
const scrub = (s) => s.replace(ID_NUMBER, "[removed]").replace(PHONE, "[removed]");

// "9:30" -> "09:30"; anything else -> null
function hhmm(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "").trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

// Code, not the AI, decides which fields and values come back.
function clean(raw = {}, today) {
  const str = (v, max = 300) => (typeof v === "string" ? scrub(v.trim()).slice(0, max) : "");
  const unreadable = Array.isArray(raw.unreadable) ? raw.unreadable.filter((x) => typeof x === "string").slice(0, 10) : [];

  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((i) => ({
      category: CATEGORIES.includes(i?.category) ? i.category : "other",
      title_en: str(i?.title_en, 120),
      title_id: str(i?.title_id, 120),
      detail: str(i?.detail, 200),
      since: str(i?.since, 40),
      status: i?.status === "past" ? "past" : "current",
    }))
    .filter((i) => i.title_en)
    .slice(0, 30);

  const followups = (Array.isArray(raw.followups) ? raw.followups : [])
    .map((f) => {
      const date = resolveDate(f?.day, f?.month, f?.year, today);
      const time = hhmm(f?.time);
      return {
        kind_en: str(f?.kind_en, 80),
        kind_id: str(f?.kind_id, 80),
        date,
        time,
        place: ["home", "clinic", "other"].includes(f?.place) ? f.place : "clinic",
        note_en: str(f?.note_en, 120),
        note_id: str(f?.note_id, 120),
      };
    })
    .filter((f) => f.kind_en && f.date) // a follow-up without a date can't go on the calendar
    .slice(0, 5);

  const issued = /^\d{4}-\d{2}-\d{2}$/.test(raw.issued_on || "") && isRealDate(raw.issued_on) ? raw.issued_on : null;
  const out = {
    doc_type: TYPES.includes(raw.doc_type) ? raw.doc_type : "other",
    title: str(raw.title, 120),
    issued_on: issued,
    issuer: str(raw.issuer, 120),
    summary_en: str(raw.summary_en, 600),
    patient_name: str(raw.patient_name, 80),
    items,
    followups,
    confidence: raw.confidence === "high" ? "high" : "low",
    unreadable,
  };
  if (!out.title || (!items.length && !followups.length && !out.summary_en)) out.confidence = "low";
  return out;
}

const isRealDate = (d) => new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

// The year is decided by code: the next time that day comes round, unless the document prints it.
function resolveDate(day, month, year, today) {
  const d = Number(day), m = Number(month);
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return null;
  const pad = (n) => String(n).padStart(2, "0");
  const thisYear = Number(today.slice(0, 4));
  let candidate = `${Number(year) || thisYear}-${pad(m)}-${pad(d)}`;
  if (!year && candidate < today) candidate = `${thisYear + 1}-${pad(m)}-${pad(d)}`;
  if (!isRealDate(candidate) || candidate < today) return null; // only upcoming follow-ups go to the calendar
  return candidate;
}
