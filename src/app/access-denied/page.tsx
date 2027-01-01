import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Access Denied",
};

export default async function AccessDeniedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const params = await searchParams;
  const reason =
    params.reason === "role"
      ? "Your current organization role does not grant permission to view or modify this section."
      : params.reason === "membership"
        ? "You are not a verified member of the requested organization."
        : "Server authorization rejected access to this resource.";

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
          style={{ color: "var(--status-danger-fg)" }}
        >
          HTTP 403
        </p>
        <h1 className="mt-1 mb-0 text-xl font-semibold">Access denied</h1>
        <p
          className="mt-2 text-sm leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          {reason} Contact an organization owner or administrator if your role
          assignment requires adjustment.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn-primary">
            Return to workspace overview
          </Link>
          <Link href="/onboarding" className="btn-secondary">
            Switch organization
          </Link>
        </div>
      </div>
    </main>
  );
}
