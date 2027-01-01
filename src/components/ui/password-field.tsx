"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";

export interface PasswordFieldProps {
  id?: string;
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (nextValue: string) => void;
  onBlur?: () => void;
  hint?: string;
  error?: string;
  required?: boolean;
  minLength?: number;
  disabled?: boolean;
}

export function PasswordField({
  id: providedId,
  name,
  label,
  autoComplete,
  value,
  onChange,
  onBlur,
  hint,
  error,
  required = true,
  minLength,
  disabled,
}: PasswordFieldProps) {
  const generatedId = useId();
  const inputId = providedId ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const warningId = `${inputId}-reveal-note`;
  const [visible, setVisible] = useState(false);

  const describedBy = [hint ? hintId : null, error ? errorId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          {label}
          {required ? <span aria-hidden="true"> *</span> : null}
        </label>
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-pressed={visible}
          aria-describedby={warningId}
          className="inline-flex min-h-6 items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium underline-offset-2 hover:underline"
          style={{ color: "var(--text-secondary)" }}
        >
          {visible ? (
            <>
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              Hide password
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Show password
            </>
          )}
        </button>
      </div>
      <span id={warningId} className="visually-hidden">
        Toggles plain-text password display on screen.
      </span>
      {hint ? (
        <p
          id={hintId}
          className="m-0 text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          {hint}
        </p>
      ) : null}
      <input
        id={inputId}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        required={required}
        minLength={minLength}
        disabled={disabled}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={describedBy || undefined}
        className="field-input"
      />
      {error ? (
        <p
          id={errorId}
          className="m-0 text-xs font-medium"
          style={{ color: "var(--status-danger-fg)" }}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
