import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page Not Found",
};

export default function NotFoundPage() {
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
        <p
          className="m-0 font-mono text-xs font-semibold tabular-nums"
          style={{ color: "var(--text-muted)" }}
        >
          HTTP 404
        </p>
        <h1 className="mt-1 mb-0 text-xl font-semibold">Page not found</h1>
        <p
          className="mt-2 text-sm leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          The address you opened does not match an active route, or the record
          belongs to a different workspace.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn-primary">
            Return to workspace
          </Link>
          <Link href="/login" className="btn-secondary">
            Sign in with another account
          </Link>
        </div>
      </div>
    </main>
  );
}
