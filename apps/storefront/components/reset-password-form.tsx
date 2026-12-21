"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { FieldError, FieldGroup } from "@perfume-aura/ui/components/field";
import { Spinner } from "@perfume-aura/ui/components/spinner";
import { loadPage } from "@/lib/load-page";
import { accountSolidAction } from "./account-styles";
import { PasswordField } from "./password-field";

const recoverPath = "/account/recover";

/** Sets a new password from the emailed link, then sends the customer to sign in. */
export function ResetPasswordForm({ token }: Readonly<{ token: string }>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const [expired, setExpired] = useState(false);

  // The link is a one-time secret: keep it out of history, bookmarks and analytics.
  useEffect(() => window.history.replaceState(window.history.state, "", recoverPath), []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("newPassword") ?? "");
    const same = newPassword === String(form.get("confirmPassword") ?? "");
    setMismatch(!same);
    setError(null);
    if (!same) return;
    setPending(true);
    try {
      const { customerAuthClient } = await import("@/lib/customer-auth-client");
      const result = await customerAuthClient.resetPassword({ newPassword, token });
      if (!result.error) {
        // A full load, so the header forgets any session the reset has ended.
        loadPage("/account/sign-in?password=changed");
        return;
      }
      if (result.error.code === "INVALID_TOKEN") setExpired(true);
      else setError(result.error.status === 429
        ? "Too many attempts. Wait a minute, then try again."
        : "The password could not be saved. Please try again.");
    } catch {
      setError("The password could not be saved. Check your connection and try again.");
    }
    setPending(false);
  }

  if (expired) {
    return (
      <div role="alert" className="grid gap-5 text-sm leading-6">
        <p>This reset link has expired or was already used. Links work once, for one hour.</p>
        <Button type="button" className={accountSolidAction} onClick={() => loadPage(recoverPath)}>
          Send a new link
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <FieldGroup className="gap-5">
        <PasswordField id="new-password" name="newPassword" label="New password" autoComplete="new-password" disabled={pending} />
        <PasswordField
          id="confirm-password"
          name="confirmPassword"
          label="Confirm new password"
          confirms
          autoComplete="new-password"
          disabled={pending}
          error={mismatch ? "The two passwords do not match." : null}
        />
        <Button type="submit" className={accountSolidAction} disabled={pending} focusableWhenDisabled={pending}>
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending ? "Saving…" : "Save new password"}
        </Button>
        {error ? <FieldError>{error}</FieldError> : null}
      </FieldGroup>
    </form>
  );
}
