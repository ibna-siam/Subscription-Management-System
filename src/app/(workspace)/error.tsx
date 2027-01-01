"use client";

import Link from "next/link";

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      className="rounded-lg p-6"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <h1 className="m-0 text-lg font-semibold">
        Workspace view failed to load
      </h1>
      <p
        className="mt-2 text-sm"
        style={{ color: "var(--text-secondary)" }}
      >
        An unexpected error interrupted this screen. Retry loading or return to
        the workspace overview.
      </p>
      {error.digest ? (
        <p
          className="mt-2 font-mono text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          Diagnostic digest: {error.digest}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="btn-primary">
          Retry view
        </button>
        <Link href="/dashboard" className="btn-secondary">
          Workspace overview
        </Link>
      </div>
    </div>
  );
}
