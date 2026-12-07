// POST /api/summarise
// Sends:   { "medicines": [...], "doses": [...], "notes": [...] }  (each record has an "id")
// Returns: { "lines": [{ "text", "source_ids" }], "questions": [{ "text", "source_ids" }], "dropped": number }
//
// Kin organises and prepares questions. It never diagnoses or suggests dose changes.
// Every line must point to real records; code drops any line that does not.

import { callGemini, parseJson, handle, HttpError } from "./_gemini.js";

const MAX_RECORDS = 300;
const MAX_LINES = 12;
const MAX_QUESTIONS = 5;

const PROMPT = `You prepare a one-page summary of a senior's week for a family to bring to a doctor's visit.
You get three lists of records as JSON: medicines, doses (due_at, given_at; given_at null = not given)
and notes (from the family or the helper). Every record has an "id".

Write:
1. "lines": short factual statements about the week: doses not given, symptoms or changes noted,
   medicine changes. Each line MUST list in "source_ids" the ids of the records it comes from.
2. "questions": up to ${MAX_QUESTIONS} questions the family could ask the doctor, each with "source_ids".

Rules:
- State only what the records say. No diagnosis, no causes, no advice, no dose suggestions.
- A possible link between a change and a symptom may only be asked as a question, never stated.
- Plain English, under 20 words per line. Use dates like "4 Dec".
- If nothing notable happened, say so in one line citing the dose records.

Return ONLY JSON: {"lines":[{"text":string,"source_ids":[string]}],"questions":[{"text":string,"source_ids":[string]}]}`;

export default handle(async (body) => {
  const medicines = Array.isArray(body.medicines) ? body.medicines : [];
  const doses = Array.isArray(body.doses) ? body.doses : [];
  const notes = Array.isArray(body.notes) ? body.notes : [];

  const total = medicines.length + doses.length + notes.length;
  if (total === 0) throw new HttpError(400, "Send at least one record");
  if (total > MAX_RECORDS) throw new HttpError(400, `Too many records (max ${MAX_RECORDS})`);

  // The set of ids that really exist. Only these may appear as sources.
  const validIds = new Set(
    [...medicines, ...doses, ...notes].map((r) => r && r.id).filter((id) => typeof id === "string")
  );
  if (validIds.size === 0) throw new HttpError(400, "Records need an 'id'");

  const answer = await callGemini([
    { text: PROMPT },
    { text: JSON.stringify({ medicines, doses, notes }) },
  ]);
  const raw = parseJson(answer);

  let dropped = 0;
  // Keep a line only if it has text and at least one real source id.
  const keep = (items, max) => {
    const out = [];
    for (const item of Array.isArray(items) ? items : []) {
      const text = typeof item?.text === "string" ? item.text.trim() : "";
      const ids = Array.isArray(item?.source_ids)
        ? [...new Set(item.source_ids.filter((id) => validIds.has(id)))]
        : [];
      if (!text || ids.length === 0) {
        dropped++;
        continue;
      }
      if (out.length < max) out.push({ text, source_ids: ids });
    }
    return out;
  };

  return {
    lines: keep(raw.lines, MAX_LINES),
    questions: keep(raw.questions, MAX_QUESTIONS),
    dropped,
  };
});