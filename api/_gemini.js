// Shared helper for calling Gemini from the api/ functions.
// Files starting with "_" are not exposed as endpoints by Vercel.
// The key comes from the AI_API_KEY environment variable and never reaches the browser.

const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

// parts: array of Gemini parts, e.g. [{ text: "..." }, { inline_data: { mime_type, data } }]
export async function callGemini(parts, { temperature = 0 } = {}) {
  const key = process.env.AI_API_KEY;
  if (!key) {
    throw new HttpError(500, "AI key is not set on the server");
  }

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: { temperature },
    }),
  });

  if (!res.ok) {
    // Log the provider's message on the server only; never send it (or the key) to the browser.
    const detail = await res.text();
    console.error(`Gemini error ${res.status}:`, detail.slice(0, 500));
    if (res.status === 429) throw new HttpError(429, "AI is busy, try again in a minute");
    throw new HttpError(502, "AI request failed");
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || "")
    .join("")
    .trim();

  if (!text) throw new HttpError(502, "AI returned no answer");
  return text;
}

// Gemini sometimes wraps JSON in ```json fences or adds a sentence; pull out the JSON object.
export function parseJson(text) {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new HttpError(502, "AI answer was not valid JSON");
  }
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Wraps a handler: only POST, consistent { error } responses.
export function handle(fn) {
  return async (req, res) => {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Use POST" });
    }
    try {
      const result = await fn(req.body || {});
      return res.status(200).json(result);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      return res.status(status).json({ error: err instanceof HttpError ? err.message : "Server error" });
    }
  };
}
