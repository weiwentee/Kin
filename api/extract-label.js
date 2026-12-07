// POST /api/extract-label
// Sends:   { "image": "<base64, no data: prefix>", "mimeType": "image/jpeg" }
// Returns: { "medicines": [ ...see the contract in the team plan... ] }
//
// Kin organises; it never diagnoses, changes doses or guesses. The family confirms every line.

import { callGemini, parseJson, handle, HttpError } from "./_gemini.js";

const SLOTS = [
  "before_breakfast", "after_breakfast", "morning",
  "before_lunch", "after_lunch", "afternoon",
  "before_dinner", "after_dinner", "evening",
  "night", "bedtime",
];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const FORMS = ["tablet", "capsule", "liquid", "inhaler", "eye_drops", "cream", "injection", "other"];
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

const PROMPT = `You read photos of medicine labels for a family caregiving app.
Copy what the label says into JSON. Do not give medical advice, do not change any dose,
and never guess. If a field is not printed on the label or you cannot read it clearly,
leave it empty (null, [] or "") and put the field name in "unreadable".

Return ONLY a JSON object, no other text, in exactly this shape:
{
  "medicines": [
    {
      "name": string,                 // medicine name as printed, e.g. "Metformin"
      "strength": string,             // e.g. "500 mg", "3.35 g/5 ml", "0.5%"
      "form": one of ${JSON.stringify(FORMS)},
      "dose": string,                 // amount per time, e.g. "1 tablet", "½ tablet", "15 ml", "2 puffs", "1 drop each eye"
      "times_per_day": number|null,   // e.g. 2 for "twice a day"; null if not stated or only "when needed"
      "slots": array of ${JSON.stringify(SLOTS)},
                                      // ONLY slots the label states (e.g. "after breakfast and after dinner").
                                      // If it says "twice a day" with no times, leave slots empty.
                                      // Never invent clock times.
      "days": array of ${JSON.stringify(DAYS)} or null,  // only if the label limits days
      "as_needed": boolean,           // true for "when needed" / "as required"
      "max_per_day": string|null,     // e.g. "8 tablets" or "4 times", only if printed
      "duration": string|null,        // e.g. "5 days", only if printed as a total. Never add up stages.
      "complex_schedule": boolean,    // true if the dose changes over time (e.g. a tapering dose).
                                      // When true, leave "dose" as "" and "duration" as null;
                                      // the full instruction goes in "label_text" only.
      "warnings": array of strings,   // printed cautions, e.g. "Swallow whole, do not chew/crush"
      "label_text": string,           // the instruction lines, copied exactly (any language)
      "patient_name": string,         // name printed on the label
      "dispensed": string|null,       // dispensing date as YYYY-MM-DD; labels use DD/MM/YY
      "confidence": "high" or "low",  // "low" if any part was hard to read
      "unreadable": array of strings  // names of fields you could not read
    }
  ]
}

Do NOT extract ID numbers (NRIC-style), MRN, batch or lot numbers, quantities or expiry dates.
If the photo shows no medicine label, return {"medicines": []}.`;

export default handle(async (body) => {
  const { image, mimeType } = body;

  if (typeof image !== "string" || image.length < 100) {
    throw new HttpError(400, "Send a photo as base64 in 'image'");
  }
  if (!IMAGE_TYPES.includes(mimeType)) {
    throw new HttpError(400, "Photo must be JPEG, PNG, WebP or HEIC");
  }

  // Accept a data URL too, but send Gemini only the base64 part.
  const data = image.includes(",") ? image.split(",").pop() : image;

  const text = await callGemini([
    { text: PROMPT },
    { inline_data: { mime_type: mimeType, data } },
  ]);

  const raw = parseJson(text);
  const list = Array.isArray(raw?.medicines) ? raw.medicines : [];
  return { medicines: list.map(clean) };
});

// Code, not the AI, guarantees every field exists and only allowed values come back.
function clean(m = {}) {
  const str = (v) => (typeof v === "string" ? v.trim() : "");
  const strOrNull = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const unreadable = Array.isArray(m.unreadable) ? m.unreadable.filter((x) => typeof x === "string") : [];

  const out = {
    name: str(m.name),
    strength: str(m.strength),
    form: FORMS.includes(m.form) ? m.form : "other",
    dose: str(m.dose),
    times_per_day: Number.isInteger(m.times_per_day) && m.times_per_day > 0 ? m.times_per_day : null,
    slots: Array.isArray(m.slots) ? m.slots.filter((s) => SLOTS.includes(s)) : [],
    days: Array.isArray(m.days) && m.days.length ? m.days.filter((d) => DAYS.includes(d)) : null,
    as_needed: m.as_needed === true,
    max_per_day: strOrNull(m.max_per_day),
    duration: strOrNull(m.duration),
    complex_schedule: m.complex_schedule === true,
    warnings: Array.isArray(m.warnings) ? m.warnings.filter((w) => typeof w === "string" && w.trim()) : [],
    label_text: str(m.label_text),
    patient_name: str(m.patient_name),
    dispensed: /^\d{4}-\d{2}-\d{2}$/.test(m.dispensed || "") ? m.dispensed : null,
    confidence: m.confidence === "high" ? "high" : "low",
    unreadable,
  };

  // A changing dose cannot be summed up as one dose or one duration: the family reads
  // label_text and sets the schedule by hand. Enforced here so it never depends on the AI.
  if (out.complex_schedule) {
    out.dose = "";
    out.duration = null;
  }

  // Missing core fields can never be "high" confidence (dose is blank on purpose when complex).
  if (!out.name || !out.strength || (!out.dose && !out.complex_schedule) || !out.label_text) {
    out.confidence = "low";
  }
  return out;
}
