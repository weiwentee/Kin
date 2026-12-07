import TopBar from '../components/TopBar'

// Built in feat/visit-summary: one page, every line links to its source note.
export default function Visit() {
  return (
    <main className="screen">
      <TopBar back="/family" />
      <h1>Doctor visit</h1>
      <p className="muted">A one-page summary of this week, plus questions for the doctor.</p>
      <div className="card muted">Coming in feat/visit-summary</div>
    </main>
  )
}
