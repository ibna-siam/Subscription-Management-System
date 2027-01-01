"use client";

import Link from "next/link";

export default function RootErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-6 py-12"
    >
      <div
        className="rounded-lg p-6"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <h1 className="m-0 text-xl font-semibold">
          Request could not be completed
        </h1>
        <p
          className="mt-2 text-sm leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          The server encountered an unexpected fault while loading this view.
          Retry the action or return to the workspace overview.
        </p>
        {error.digest ? (
          <p
            className="mt-2 font-mono text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            Diagnostic digest: {error.digest}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" onClick={reset} className="btn-primary">
            Retry request
          </button>
          <Link href="/dashboard" className="btn-secondary">
            Go to workspace overview
          </Link>
        </div>
      </div>
    </main>
  );
}
