// Deletes what Kin no longer needs: notes, dose records, dose photos and voice notes older than
// the family's "keep for" setting (7, 14 or 30 days), past visits, and access-log and supply-history
// lines over 30 days. Medicines, label photos, supplies and the health profile stay: they are current.
// Scanned document photos are kept only if the family chose to, and go when the family deletes them.
//
// Two ways in:
//   GET  — Vercel's daily cron (see vercel.json). Needs CRON_SECRET. Cleans every senior.
//   POST — the family's "Delete old data now" button. Sends the signed-in user's token.
//          Cleans only that family's senior.
//
// Server-only settings in Vercel (never prefix these with VITE_):
//   SUPABASE_SERVICE_ROLE_KEY  admin key: can bypass the security rules, so it must stay on the server
//   CRON_SECRET                any long random string; Vercel sends it with the cron call

import { createClient } from "@supabase/supabase-js";

const DAY = 24 * 60 * 60 * 1000;

export default async function handler(req, res) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(500).json({ error: "Clean-up is not set up on the server" });
  const admin = createClient(url, key, { auth: { persistSession: false } });

  try {
    if (req.method === "GET") {
      const secret = process.env.CRON_SECRET;
      if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
        return res.status(401).json({ error: "Not allowed" });
      }
      const { data, error } = await admin.from("patients").select("id, retention_days");
      if (error) throw error;
      for (const p of data) await purge(admin, p.id, p.retention_days, null);
      return res.status(200).json({ cleaned: data.length });
    }

    if (req.method === "POST") {
      const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      const { data: who, error: authErr } = token ? await admin.auth.getUser(token) : { data: null };
      if (authErr || !who?.user) return res.status(401).json({ error: "Please sign in again" });

      const { data: member } = await admin
        .from("care_members")
        .select("patient_id")
        .eq("user_id", who.user.id)
        .eq("role", "family")
        .limit(1)
        .maybeSingle();
      if (!member) return res.status(403).json({ error: "Only family can delete data" });

      const { data: p } = await admin.from("patients").select("*").eq("id", member.patient_id).single();
      const result = await purge(admin, member.patient_id, p?.retention_days, who.user.id);
      return res.status(200).json(result);
    }

    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Use GET or POST" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Clean-up failed" });
  }
}

async function purge(admin, patientId, retentionDays, userId) {
  const days = [7, 14, 30].includes(retentionDays) ? retentionDays : 7;
  const cutoff = new Date(Date.now() - days * DAY).toISOString();
  const todaySG = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore" }).format(new Date());

  // Old notes and their voice recordings
  const notes = await must(admin.from("notes").select("id, audio_path").eq("patient_id", patientId).lt("created_at", cutoff));
  const voice = notes.map((n) => n.audio_path).filter(Boolean);
  if (voice.length) await admin.storage.from("voice-notes").remove(voice);
  if (notes.length) await must(admin.from("notes").delete().in("id", notes.map((n) => n.id)));

  // Old dose records and their photos
  const doses = await must(admin.from("dose_logs").select("id, photo_path").eq("patient_id", patientId).lt("scheduled_for", cutoff));
  const photos = doses.map((d) => d.photo_path).filter(Boolean);
  if (photos.length) await admin.storage.from("dose-photos").remove(photos);
  if (doses.length) await must(admin.from("dose_logs").delete().in("id", doses.map((d) => d.id)));

  // Visits that have passed (ignore if the appointments table isn't there yet)
  await admin.from("appointments").delete().eq("patient_id", patientId).lt("visit_date", todaySG);

  // Access log and supply history keep 30 days (supply_events: ignore if migration 010 isn't run yet)
  const month = new Date(Date.now() - 30 * DAY).toISOString();
  await admin.from("access_log").delete().eq("patient_id", patientId).lt("at", month);
  await admin.from("supply_events").delete().eq("patient_id", patientId).lt("at", month);

  const result = { days, notes: notes.length, doses: doses.length, photos: photos.length, voice: voice.length };
  await admin.from("access_log").insert({
    patient_id: patientId,
    user_id: userId,
    action: userId ? "delete_old" : "auto_delete",
    detail: `Older than ${days} days: ${result.notes} notes, ${result.doses} dose records, ${result.photos} photos, ${result.voice} voice notes`,
  });
  return result;
}

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}
