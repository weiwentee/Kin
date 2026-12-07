-- Kin: limit what can be uploaded to each storage bucket.
-- Run once in Supabase > SQL Editor, after 001_schema.sql.

-- Photos: images only, max 5 MB (the app shrinks them to well under 1 MB anyway)
update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = '{image/jpeg,image/png,image/webp,image/heic}'
where id in ('dose-photos', 'label-photos');

-- Voice notes: audio only, max 10 MB
update storage.buckets
set file_size_limit = 10485760,
    allowed_mime_types = '{audio/webm,audio/mp4,audio/mpeg,audio/ogg,audio/wav}'
where id = 'voice-notes';
