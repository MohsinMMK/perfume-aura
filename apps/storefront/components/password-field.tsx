"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { FormField } from "./form-field";

/** A password field with a show/hide control and the length rule. */
export function PasswordField({
  id,
  name = "password",
  label = "Password",
  autoComplete,
  disabled,
  confirms = false,
  error,
}: Readonly<{
  id: string;
  name?: string;
  label?: string;
  autoComplete: "new-password" | "current-password";
  disabled: boolean;
  /** Repeats a new password above it, so the length rule is not shown twice. */
  confirms?: boolean;
  error?: ReactNode;
}>) {
  const [visible, setVisible] = useState(false);
  const isNew = autoComplete === "new-password";

  return (
    <FormField
      id={id}
      name={name}
      label={label}
      type={visible ? "text" : "password"}
      minLength={isNew ? 12 : undefined}
      maxLength={256}
      autoComplete={autoComplete}
      required
      disabled={disabled}
      error={error}
      hint={isNew && !confirms ? "Use 12–256 characters." : null}
      trailing={(
        <Button
          type="button"
          variant="ghost"
          className="absolute right-1 top-1/2 min-w-16 -translate-y-1/2 px-3 active:not-aria-[haspopup]:-translate-y-1/2"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          disabled={disabled}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? "Hide" : "Show"}
        </Button>
      )}
    />
  );
}
