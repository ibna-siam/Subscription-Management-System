"use client";

import Link from "next/link";
import { type FormEvent, useId, useState } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { authClient } from "@/modules/auth/client";

export function ForgotPasswordForm({
  emailConfigured,
}: {
  emailConfigured: boolean;
}) {
  const emailId = useId();
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<{
    tone: "success" | "warning" | "error";
    title: string;
    detail: string;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOutcome(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setFieldError("Enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await authClient.requestPasswordReset({
        email: normalizedEmail,
        redirectTo: "/reset-password",
      });

      if (error) {
        setOutcome({
          tone: "error",
          title: "Password reset request failed",
          detail: error.message || "Unable to initiate password reset.",
        });
        return;
      }

      if (!emailConfigured) {
        setOutcome({
          tone: "warning",
          title: "No reset email was sent (provider not configured)",
          detail:
            "RESEND_API_KEY and EMAIL_FROM are not set on the server. Configure Resend before requesting password reset emails.",
        });
        return;
      }

      setOutcome({
        tone: "success",
        title: "Check your email if an account exists",
        detail: `If ${normalizedEmail} matches an active account, a password reset link has been dispatched.`,
      });
    } catch {
      setOutcome({
        tone: "error",
        title: "Network error",
        detail: "Unable to contact the authentication service.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-xl font-semibold">Reset your password</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Enter your account email address to request a single-use reset link.
        </p>
      </div>

      {!emailConfigured ? (
        <AlertBanner
          tone="warning"
          title="Email delivery is not configured on this server"
        >
          RESEND_API_KEY and EMAIL_FROM are missing. Password reset emails
          cannot be delivered until configured.
        </AlertBanner>
      ) : null}

      {outcome ? (
        <AlertBanner tone={outcome.tone} title={outcome.title}>
          {outcome.detail}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className="text-sm font-medium">
            Account email<span aria-hidden="true"> *</span>
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldError) setFieldError(undefined);
            }}
            aria-invalid={fieldError ? "true" : undefined}
            aria-describedby={fieldError ? `${emailId}-error` : undefined}
            className="field-input"
          />
          {fieldError ? (
            <p
              id={`${emailId}-error`}
              className="m-0 text-xs font-medium"
              style={{ color: "var(--status-danger-fg)" }}
            >
              {fieldError}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="btn-primary w-full"
        >
          {submitting ? "Requesting reset link..." : "Send password reset link"}
        </button>
      </form>

      <div
        className="pt-2 text-center text-sm"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <Link
          href="/login"
          className="font-semibold underline-offset-2 hover:underline"
          style={{ color: "var(--accent)" }}
        >
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
