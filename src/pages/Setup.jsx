import TopBar from '../components/TopBar'

// Built in feat/label-confirm: photo -> AI draft -> family confirms each line.
export default function Setup() {
  return (
    <main className="screen">
      <TopBar back="/family" />
      <h1>Add a medicine</h1>
      <p className="muted">Photograph the label. Kin drafts the schedule, and you confirm each line.</p>
      <div className="card muted">Coming in feat/label-confirm</div>
    </main>
  )
}
