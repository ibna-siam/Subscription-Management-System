"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { authClient } from "@/modules/auth/client";

export function VerifyEmailPanel({
  email,
  emailConfigured,
  justRegistered,
  requiredForLogin,
}: {
  email: string;
  emailConfigured: boolean;
  justRegistered: boolean;
  requiredForLogin: boolean;
}) {
  const [resending, setResending] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning" | "error";
    title: string;
    detail: string;
  } | null>(null);

  async function handleResend() {
    if (!email) return;
    setFeedback(null);
    setResending(true);

    try {
      const { error } = await authClient.sendVerificationEmail({
        email,
        callbackURL: "/onboarding",
      });

      if (error) {
        setFeedback({
          tone: "error",
          title: "Could not request verification link",
          detail: error.message || "Try again in a moment.",
        });
        return;
      }

      if (!emailConfigured) {
        setFeedback({
          tone: "warning",
          title: "No email was sent (provider not configured)",
          detail:
            "Verification token generation ran, but RESEND_API_KEY and EMAIL_FROM are not configured on the server.",
        });
        return;
      }

      setFeedback({
        tone: "success",
        title: "Verification email requested",
        detail: `Check ${email} for the verification link.`,
      });
    } catch {
      setFeedback({
        tone: "error",
        title: "Network error",
        detail: "Unable to contact the authentication endpoint.",
      });
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-xl font-semibold">Verify your email address</h1>
        <p
          className="m-0 mt-1 text-sm leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          {email
            ? `Email verification is required for ${email} before accessing an organization workspace.`
            : "Confirm your email address using the verification link sent to your inbox."}
        </p>
      </div>

      {!emailConfigured ? (
        <AlertBanner
          tone="warning"
          title="Email delivery is not configured (no email was sent)"
        >
          RESEND_API_KEY and EMAIL_FROM are not set in the server environment.
          Configure Resend and click &ldquo;Resend verification link&rdquo; to
          deliver the confirmation email.
        </AlertBanner>
      ) : justRegistered ? (
        <AlertBanner tone="info" title="Account created">
          Open the verification email sent to{" "}
          <strong>{email || "your inbox"}</strong> and follow the confirmation
          link.
        </AlertBanner>
      ) : requiredForLogin ? (
        <AlertBanner tone="warning" title="Verification required before sign-in">
          Your email address has not been verified yet. Confirm via your inbox
          or request a fresh link below.
        </AlertBanner>
      ) : null}

      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}

      {email ? (
        <button
          type="button"
          onClick={handleResend}
          disabled={resending}
          className="btn-primary w-full"
        >
          {resending ? "Requesting link..." : "Resend verification link"}
        </button>
      ) : null}

      <div
        className="pt-3 text-center text-sm"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <Link
          href="/login"
          className="font-semibold underline-offset-2 hover:underline"
          style={{ color: "var(--accent)" }}
        >
          Return to sign in
        </Link>
      </div>
    </div>
  );
}
