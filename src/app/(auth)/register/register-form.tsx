"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { PasswordField } from "@/components/ui/password-field";
import { authClient } from "@/modules/auth/client";

export function RegisterForm({
  nextPath,
  emailConfigured,
}: {
  nextPath: string;
  emailConfigured: boolean;
}) {
  const router = useRouter();
  const nameId = useId();
  const emailId = useId();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const nextErrors: typeof fieldErrors = {};
    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      nextErrors.name = "Enter your full name (at least 2 characters).";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      nextErrors.email = "Enter a valid work email address.";
    }
    if (password.length < 8) {
      nextErrors.password = "Password must contain at least 8 characters.";
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await authClient.signUp.email({
        name: trimmedName,
        email: normalizedEmail,
        password,
        callbackURL: nextPath,
      });

      if (error) {
        setFormError(
          error.message || "Registration could not be completed.",
        );
        return;
      }

      router.push(
        `/verify-email?email=${encodeURIComponent(normalizedEmail)}&registered=1`,
      );
    } catch {
      setFormError(
        "Unable to reach the registration service. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-xl font-semibold">Create your account</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Set up your operator identity before creating or joining an
          organization.
        </p>
      </div>

      {!emailConfigured ? (
        <AlertBanner
          tone="warning"
          title="Email delivery is not configured on this server"
        >
          RESEND_API_KEY and EMAIL_FROM are missing. Account creation will
          succeed, but no verification email will be delivered until Resend is
          configured.
        </AlertBanner>
      ) : null}

      {formError ? (
        <AlertBanner tone="error" title="Account creation failed">
          {formError}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="flex flex-col gap-1">
          <label htmlFor={nameId} className="text-sm font-medium">
            Full name<span aria-hidden="true"> *</span>
          </label>
          <input
            id={nameId}
            name="name"
            type="text"
            autoComplete="name"
            required
            maxLength={100}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
            onBlur={() => {
              if (name.trim().length > 0 && name.trim().length < 2) {
                setFieldErrors((prev) => ({
                  ...prev,
                  name: "Enter at least 2 characters.",
                }));
              }
            }}
            aria-invalid={fieldErrors.name ? "true" : undefined}
            aria-describedby={fieldErrors.name ? `${nameId}-error` : undefined}
            className="field-input"
          />
          {fieldErrors.name ? (
            <p
              id={`${nameId}-error`}
              className="m-0 text-xs font-medium"
              style={{ color: "var(--status-danger-fg)" }}
            >
              {fieldErrors.name}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className="text-sm font-medium">
            Work email<span aria-hidden="true"> *</span>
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
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }
            }}
            onBlur={() => {
              const trimmed = email.trim();
              if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
                setFieldErrors((prev) => ({
                  ...prev,
                  email: "Enter a valid email address.",
                }));
              }
            }}
            aria-invalid={fieldErrors.email ? "true" : undefined}
            aria-describedby={fieldErrors.email ? `${emailId}-error` : undefined}
            className="field-input"
          />
          {fieldErrors.email ? (
            <p
              id={`${emailId}-error`}
              className="m-0 text-xs font-medium"
              style={{ color: "var(--status-danger-fg)" }}
            >
              {fieldErrors.email}
            </p>
          ) : null}
        </div>

        <PasswordField
          name="password"
          label="Password"
          autoComplete="new-password"
          hint="Minimum 8 characters."
          minLength={8}
          value={password}
          onChange={(val) => {
            setPassword(val);
            if (fieldErrors.password) {
              setFieldErrors((prev) => ({ ...prev, password: undefined }));
            }
          }}
          onBlur={() => {
            if (password.length > 0 && password.length < 8) {
              setFieldErrors((prev) => ({
                ...prev,
                password: "Password must contain at least 8 characters.",
              }));
            }
          }}
          error={fieldErrors.password}
          disabled={submitting}
        />

        <button
          type="submit"
          disabled={submitting}
          className="btn-primary w-full"
        >
          {submitting ? "Creating account..." : "Create account"}
        </button>
      </form>

      <p
        className="m-0 pt-2 text-center text-sm"
        style={{
          color: "var(--text-secondary)",
          borderTop: "1px solid var(--border-subtle)",
        }}
      >
        Already registered?{" "}
        <Link
          href={`/login${nextPath !== "/onboarding" ? `?next=${encodeURIComponent(nextPath)}` : ""}`}
          className="font-semibold underline-offset-2 hover:underline"
          style={{ color: "var(--accent)" }}
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
