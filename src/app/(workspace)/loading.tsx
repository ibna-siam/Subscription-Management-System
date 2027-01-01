export default function WorkspaceLoading() {
  return (
    <div aria-busy="true" className="space-y-5">
      <span className="visually-hidden">Loading section</span>
      <div
        className="h-7 w-64 rounded"
        style={{ backgroundColor: "var(--bg-subtle)" }}
      />
      <div
        className="h-4 w-96 max-w-full rounded"
        style={{ backgroundColor: "var(--bg-subtle)" }}
      />
      <div
        className="h-64 w-full rounded-lg"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      />
    </div>
  );
}
