import TopBar from '../components/TopBar'

// Built in feat/voice-notes: record in Indonesian, family reads it in English.
export default function HelperNote() {
  return (
    <main className="screen">
      <TopBar back="/helper" />
      <h1>Catatan suara</h1>
      <p className="muted">Rekam catatan dalam Bahasa Indonesia. Keluarga akan membacanya dalam bahasa Inggris.</p>
      <div className="card muted">Segera hadir (feat/voice-notes)</div>
    </main>
  )
}
