"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { PasswordField } from "@/components/ui/password-field";
import { authClient } from "@/modules/auth/client";

export function LoginForm({
  nextPath,
  resetSuccess,
  verifiedSuccess,
}: {
  nextPath: string;
  resetSuccess: boolean;
  verifiedSuccess: boolean;
}) {
  const router = useRouter();
  const emailId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [emailFieldError, setEmailFieldError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  function validateEmailOnBlur() {
    const trimmed = email.trim();
    if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailFieldError("Enter a valid email address (for example, name@company.com).");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailFieldError("Enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await authClient.signIn.email({
        email: normalizedEmail,
        password,
      });

      if (error) {
        if (
          error.code === "EMAIL_NOT_VERIFIED" ||
          error.message?.toLowerCase().includes("verify")
        ) {
          router.push(
            `/verify-email?email=${encodeURIComponent(normalizedEmail)}&reason=required`,
          );
          return;
        }
        setErrorMessage(
          error.message || "Invalid email address or password.",
        );
        return;
      }

      router.push(nextPath);
      router.refresh();
    } catch {
      setErrorMessage(
        "Unable to reach the authentication service. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-xl font-semibold">Sign in to your account</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Access your organization workspace and governance tools.
        </p>
      </div>

      {resetSuccess ? (
        <AlertBanner tone="success" title="Password updated">
          Sign in with your new password to continue.
        </AlertBanner>
      ) : null}

      {verifiedSuccess ? (
        <AlertBanner tone="success" title="Email address verified">
          Your account is active. Sign in below.
        </AlertBanner>
      ) : null}

      {errorMessage ? (
        <AlertBanner tone="error" title="Sign-in failed">
          {errorMessage}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className="text-sm font-medium">
            Work email<span aria-hidden="true"> *</span>
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="username"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailFieldError) setEmailFieldError(undefined);
            }}
            onBlur={validateEmailOnBlur}
            aria-invalid={emailFieldError ? "true" : undefined}
            aria-describedby={emailFieldError ? `${emailId}-error` : undefined}
            className="field-input"
          />
          {emailFieldError ? (
            <p
              id={`${emailId}-error`}
              className="m-0 text-xs font-medium"
              style={{ color: "var(--status-danger-fg)" }}
            >
              {emailFieldError}
            </p>
          ) : null}
        </div>

        <PasswordField
          name="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          disabled={submitting}
        />

        <div className="flex items-center justify-end">
          <Link
            href="/forgot-password"
            className="text-xs font-medium underline-offset-2 hover:underline"
            style={{ color: "var(--accent)" }}
          >
            Forgot password?
          </Link>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="btn-primary w-full"
        >
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <p
        className="m-0 pt-2 text-center text-sm"
        style={{
          color: "var(--text-secondary)",
          borderTop: "1px solid var(--border-subtle)",
        }}
      >
        Need a new account?{" "}
        <Link
          href={`/register${nextPath !== "/dashboard" ? `?next=${encodeURIComponent(nextPath)}` : ""}`}
          className="font-semibold underline-offset-2 hover:underline"
          style={{ color: "var(--accent)" }}
        >
          Create account
        </Link>
      </p>
    </div>
  );
}
