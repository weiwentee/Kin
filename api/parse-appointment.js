// POST /api/parse-appointment
// Sends:   { "text": "There's physiotherapist on the 25th of July, home visit", "today": "2026-12-08" }
// Returns: { kind_en, kind_id, date, time, place, note_en, note_id, unclear: [field names] }
//
// Same safety design as extract-label: copy only what the text says, leave gaps empty,
// never invent a time. The family checks every field before anything is saved.

import { callGemini, parseJson, handle, HttpError } from "./_gemini.js";

const PROMPT = `A family member typed a message about a care visit for an elderly relative.
Pull out ONLY what the message says.

Return ONLY JSON:
{
  "kind_en": string,          // who is coming or where to go, e.g. "Physiotherapist", "Doctor review"
  "kind_id": string,          // the same in Bahasa Indonesia, e.g. "Fisioterapis"
  "day": number|null,         // day of month, e.g. 25
  "month": number|null,       // 1-12, e.g. 7 for July
  "year": number|null,        // only if the message says the year
  "time": string|null,        // "HH:MM" 24-hour, only if the message says a time
  "place": "home"|"clinic"|"other"|null,
  "note_en": string,          // short extra detail in English, e.g. "Home visit"; "" if none
  "note_id": string           // the same note in Bahasa Indonesia; "" if none
}

Rules:
- Never guess. If the message doesn't say it, use null.
- Words like "tomorrow" or "next Monday": work them out from today's date given below.
- No medical advice, no extra words.`;

export default handle(async (body) => {
  const { text, today } = body;
  if (typeof text !== "string" || !text.trim() || text.length > 500) {
    throw new HttpError(400, "Send 'text' under 500 characters");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today))) {
    throw new HttpError(400, "Send 'today' as YYYY-MM-DD");
  }

  const answer = await callGemini([{ text: `${PROMPT}\n\nToday is ${today}.\nMessage:\n${text.trim()}` }]);
  const raw = parseJson(answer);

  const str = (v) => (typeof v === "string" ? v.trim() : "");
  const unclear = [];

  // The year is decided by code, not AI: the next time that day comes round.
  let date = null;
  const day = Number(raw.day), month = Number(raw.month);
  if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
    const pad = (n) => String(n).padStart(2, "0");
    const thisYear = Number(today.slice(0, 4));
    let year = Number(raw.year) || thisYear;
    let candidate = `${year}-${pad(month)}-${pad(day)}`;
    if (!raw.year && candidate < today) candidate = `${year + 1}-${pad(month)}-${pad(day)}`;
    // Reject impossible dates like 31 June
    const check = new Date(`${candidate}T12:00:00Z`);
    if (check.toISOString().slice(0, 10) === candidate) date = candidate;
  }
  if (!date) unclear.push("date");

  const time = /^\d{2}:\d{2}$/.test(str(raw.time)) ? str(raw.time) : null;
  if (!time) unclear.push("time");

  const place = ["home", "clinic", "other"].includes(raw.place) ? raw.place : null;
  if (!place) unclear.push("place");

  const kind_en = str(raw.kind_en);
  if (!kind_en) unclear.push("kind");

  return {
    kind_en,
    kind_id: str(raw.kind_id),
    date,
    time,
    place,
    note_en: str(raw.note_en),
    note_id: str(raw.note_id),
    unclear,
  };
});
