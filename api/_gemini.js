// Shared helper for calling Gemini from the api/ functions.
// Files starting with "_" are not exposed as endpoints by Vercel.
// The key comes from the AI_API_KEY environment variable and never reaches the browser.

// Main model, then a lighter fallback if the main one is overloaded.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";
const BUSY = [429, 500, 503, 504]; // worth retrying: rate limit or temporary overload

const endpoint = (model) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// parts: array of Gemini parts, e.g. [{ text: "..." }, { inline_data: { mime_type, data } }]
export async function callGemini(parts, { temperature = 0 } = {}) {
  const key = process.env.AI_API_KEY;
  if (!key) {
    throw new HttpError(500, "AI key is not set on the server");
  }

  // Thinking (private reasoning before answering) is on by default and slow.
  // Copying a label needs little of it. Set GEMINI_THINKING=off in Vercel to send no setting.
  const thinking = process.env.GEMINI_THINKING || "on";
  const makeBody = (model) => {
    const generationConfig = { temperature };
    if (thinking !== "off") {
      generationConfig.thinkingConfig = {
        thinkingLevel: model.includes("lite") ? "minimal" : "low",
      };
    }
    return JSON.stringify({ contents: [{ role: "user", parts }], generationConfig });
  };

  // Overload usually lasts minutes, so retrying the busy model just wastes time.
  // Main model once, then straight to the fallback, then one last try of each after a pause.
  const attempts = [
    [MODEL, 0], [FALLBACK_MODEL, 0],
    [FALLBACK_MODEL, 1000], [MODEL, 1000],
  ];

  let res;
  for (const [model, wait] of attempts) {
    if (wait) await sleep(wait);
    const t0 = Date.now();
    res = await fetch(endpoint(model), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: makeBody(model),
    });
    console.log(`Gemini ${model}: ${res.status} in ${Date.now() - t0} ms`);
    if (res.ok) break;

    // Log the provider's message on the server only; never send it (or the key) to the browser.
    const detail = await res.text();
    console.error(`Gemini error ${res.status} (${model}):`, detail.slice(0, 500));
    if (!BUSY.includes(res.status)) throw new HttpError(502, "AI request failed");
  }

  if (!res.ok) throw new HttpError(503, "AI is busy right now, try again in a minute");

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
      await requireMember(req);
      const result = await fn(req.body || {});
      return res.status(200).json(result);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      return res.status(status).json({ error: err instanceof HttpError ? err.message : "Server error" });
    }
  };
}

// Only signed-in members of a care circle may use the AI (it costs quota and handles health data).
async function requireMember(req) {
  const url = process.env.VITE_SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new HttpError(500, "Sign-in check is not set up on the server");

  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Please sign in again");

  // Row-level security only returns care circles this user belongs to,
  // so an empty list means they are not a member of any.
  const res = await fetch(`${url}/rest/v1/care_members?select=patient_id&limit=1`, {
    headers: { apikey: anon, Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 || res.status === 403) throw new HttpError(401, "Please sign in again");
  if (!res.ok) throw new HttpError(502, "Could not check sign-in");

  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new HttpError(403, "Only members of a care circle can use this");
  }
}