"use client";

import { useState, type ReactNode } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";

/** A password input with its label, a show/hide control and the length rule. */
export function PasswordField({
  id,
  name = "password",
  label = "Password",
  autoComplete,
  disabled,
  labelAction,
  confirms = false,
  error,
}: Readonly<{
  id: string;
  name?: string;
  label?: string;
  autoComplete: "new-password" | "current-password";
  disabled: boolean;
  labelAction?: ReactNode;
  /** Repeats a new password above it, so the length rule is not shown twice. */
  confirms?: boolean;
  error?: string | null;
}>) {
  const [visible, setVisible] = useState(false);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const isNew = autoComplete === "new-password";
  const showHint = isNew && !confirms;

  return (
    <Field data-invalid={Boolean(error) || undefined}>
      <div className="flex min-h-6 items-center justify-between gap-4">
        <FieldLabel htmlFor={id} className="text-sm font-semibold">{label}</FieldLabel>
        {labelAction}
      </div>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          minLength={isNew ? 12 : undefined}
          maxLength={256}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={[showHint && hintId, error && errorId].filter(Boolean).join(" ") || undefined}
          className="min-h-13 rounded-[var(--aura-radius)] border-black/25 bg-transparent px-4 pr-20 text-[var(--aura-ink)] placeholder:text-[#6f675d] focus-visible:border-[var(--aura-ink)] focus-visible:ring-black/15"
          required
          disabled={disabled}
        />
        <button
          type="button"
          className="absolute inset-y-0 right-1 min-w-16 rounded-md px-3 text-sm font-semibold text-[var(--aura-text-muted-on-ivory)] hover:text-[var(--aura-ink)] focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--aura-ink)] disabled:cursor-not-allowed disabled:opacity-50"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          disabled={disabled}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      {showHint ? (
        <FieldDescription id={hintId} className="text-[var(--aura-text-muted-on-ivory)]">
          Use 12–256 characters.
        </FieldDescription>
      ) : null}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </Field>
  );
}
