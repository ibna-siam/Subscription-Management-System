export default function RootLoading() {
  return (
    <main
      id="main-content"
      aria-busy="true"
      className="mx-auto max-w-5xl px-4 py-12 sm:px-8"
    >
      <span className="visually-hidden">Loading workspace data</span>
      <div className="space-y-4">
        <div
          className="h-7 w-56 rounded"
          style={{ backgroundColor: "var(--bg-subtle)" }}
        />
        <div
          className="h-4 w-80 rounded"
          style={{ backgroundColor: "var(--bg-subtle)" }}
        />
        <div
          className="mt-6 h-48 w-full rounded-lg"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        />
      </div>
    </main>
  );
}
