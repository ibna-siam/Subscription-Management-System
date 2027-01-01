"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { PasswordField } from "@/components/ui/password-field";
import { authClient } from "@/modules/auth/client";

export function ResetPasswordForm({
  token,
  urlError,
}: {
  token: string;
  urlError?: string;
}) {
  const router = useRouter();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!token || urlError) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="m-0 text-xl font-semibold">
            Invalid or expired reset link
          </h1>
          <p
            className="m-0 mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Password reset tokens are single-use and time-limited. Request a
            fresh reset link to continue.
          </p>
        </div>
        <Link href="/forgot-password" className="btn-primary w-full">
          Request a new reset link
        </Link>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldError(undefined);

    if (newPassword.length < 8) {
      setFieldError("New password must contain at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setFieldError("Password confirmation does not match.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await authClient.resetPassword({
        newPassword,
        token,
      });

      if (error) {
        setFormError(
          error.message ||
            "Reset token is invalid or expired. Request a new reset link.",
        );
        return;
      }

      router.push("/login?reset=success");
    } catch {
      setFormError(
        "Unable to contact the authentication service. Try again shortly.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-xl font-semibold">Choose a new password</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Set a strong password of at least 8 characters for your account.
        </p>
      </div>

      {formError ? (
        <AlertBanner tone="error" title="Could not update password">
          {formError}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <PasswordField
          name="newPassword"
          label="New password"
          autoComplete="new-password"
          hint="Minimum 8 characters."
          minLength={8}
          value={newPassword}
          onChange={setNewPassword}
          disabled={submitting}
        />

        <PasswordField
          name="confirmPassword"
          label="Confirm new password"
          autoComplete="new-password"
          minLength={8}
          value={confirmPassword}
          onChange={(val) => {
            setConfirmPassword(val);
            if (fieldError) setFieldError(undefined);
          }}
          error={fieldError}
          disabled={submitting}
        />

        <button
          type="submit"
          disabled={submitting}
          className="btn-primary w-full"
        >
          {submitting ? "Updating password..." : "Update password"}
        </button>
      </form>
    </div>
  );
}
