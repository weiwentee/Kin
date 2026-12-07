// POST /api/translate
// Text:       { "text": "...", "from": "id", "to": "en" }
// Voice note: { "audio": "<base64>", "mimeType": "audio/webm", "from": "id", "to": "en" }
// Returns:    { "original_text", "original_lang", "translated_text", "translated_lang" }

import { callGemini, parseJson, handle, HttpError } from "./_gemini.js";

const LANGS = { id: "Bahasa Indonesia", en: "English" };

// iPhone records "audio/mp4", which Gemini calls "audio/m4a".
const AUDIO_TYPES = {
  "audio/webm": "audio/webm",
  "audio/ogg": "audio/ogg",
  "audio/mp4": "audio/m4a",
  "audio/m4a": "audio/m4a",
  "audio/x-m4a": "audio/m4a",
  "audio/aac": "audio/aac",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mp3",
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
};

const RULES = `Rules:
- Translate faithfully and completely. Do not add, explain, summarise or give advice.
- Keep medicine names, doses, numbers, times and people's names exactly as said.
- Keep the speaker's meaning and tone; plain everyday words.
- If a word or phrase is unclear, write [unclear] in its place. Never guess.`;

export default handle(async (body) => {
  const { text, audio, mimeType, from, to } = body;

  if (!LANGS[from] || !LANGS[to] || from === to) {
    throw new HttpError(400, "Set 'from' and 'to' to 'id' or 'en', different from each other");
  }
  if (!text && !audio) throw new HttpError(400, "Send 'text' or 'audio'");

  // ---- Text ----
  if (text) {
    if (typeof text !== "string" || text.length > 5000) {
      throw new HttpError(400, "Text must be a string under 5000 characters");
    }
    const answer = await callGemini([
      {
        text: `Translate the text below from ${LANGS[from]} to ${LANGS[to]}.
${RULES}
Return ONLY JSON: {"translated_text": string}

Text:
${text}`,
      },
    ]);
    const out = parseJson(answer);
    const translated = typeof out.translated_text === "string" ? out.translated_text.trim() : "";
    if (!translated) throw new HttpError(502, "AI returned no translation");
    return result(text.trim(), from, translated, to);
  }

  // ---- Voice note: write down what was said, then translate, in one call ----
  const baseType = String(mimeType || "").split(";")[0].trim().toLowerCase();
  const geminiType = AUDIO_TYPES[baseType];
  if (!geminiType) throw new HttpError(400, "Unsupported audio format");
  if (typeof audio !== "string" || audio.length < 100) {
    throw new HttpError(400, "Send the recording as base64 in 'audio'");
  }
  const data = audio.includes(",") ? audio.split(",").pop() : audio;

  const answer = await callGemini([
    {
      text: `This is a voice note from a caregiver, spoken in ${LANGS[from]}.
1. Write down exactly what was said, in ${LANGS[from]} ("original_text").
2. Translate it to ${LANGS[to]} ("translated_text").
${RULES}
If there is no clear speech, return empty strings.
Return ONLY JSON: {"original_text": string, "translated_text": string}`,
    },
    { inline_data: { mime_type: geminiType, data } },
  ]);
  const out = parseJson(answer);
  const original = typeof out.original_text === "string" ? out.original_text.trim() : "";
  const translated = typeof out.translated_text === "string" ? out.translated_text.trim() : "";
  if (!original || !translated) {
    throw new HttpError(422, "Couldn't hear that clearly, please record again");
  }
  return result(original, from, translated, to);
});

function result(original_text, original_lang, translated_text, translated_lang) {
  return { original_text, original_lang, translated_text, translated_lang };
}