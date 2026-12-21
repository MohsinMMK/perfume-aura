"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { FieldError } from "@perfume-aura/ui/components/field";
import { customerAuthClient } from "@/lib/customer-auth-client";
import {
  accountMuted,
  accountOutlineAction,
  accountPanel,
  accountPanelTitle,
} from "./account-styles";
import { PasswordField } from "./password-field";

const tooManyAttempts = "Too many attempts. Wait a minute, then try again.";

type Failure = Readonly<{ field: "current" | "new" | "confirm" | "form"; message: string }>;

/** Changes a password, or emails a link that sets the first one for a Google-only customer. */
export function AccountPasswordForm({ email, hasPassword }: Readonly<{ email: string; hasPassword: boolean }>) {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const errorFor = (field: Failure["field"]) => failure?.field === field ? failure.message : null;

  async function run(action: () => Promise<Failure | null>, success: string) {
    setPending(true);
    setDone(null);
    setFailure(null);
    try {
      const failed = await action();
      if (failed) setFailure(failed);
      else setDone(success);
      return !failed;
    } catch {
      setFailure({ field: "form", message: "That did not work. Check your connection and try again." });
      return false;
    } finally {
      setPending(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = String(values.get("currentPassword") ?? "");
    const newPassword = String(values.get("newPassword") ?? "");
    const changed = await run(async () => {
      if (newPassword !== String(values.get("confirmPassword") ?? "")) {
        return { field: "confirm", message: "The two passwords do not match." };
      }
      if (newPassword === currentPassword) {
        return { field: "new", message: "Choose a password you are not using now." };
      }
      const { error } = await customerAuthClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (!error) return null;
      if (error.code === "INVALID_PASSWORD") return { field: "current", message: "Your current password is incorrect." };
      return { field: "form", message: error.status === 429 ? tooManyAttempts : "Your password could not be changed. Please try again." };
    }, "Password changed. Your other devices are signed out.");
    if (changed) form.reset();
  }

  const emailLink = () => run(async () => {
    const { error } = await customerAuthClient.requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/account/recover`,
    });
    return error
      ? { field: "form", message: error.status === 429 ? tooManyAttempts : "The email could not be sent. Please try again." }
      : null;
  }, "Check your email for the link. It works once, for one hour.");

  return (
    <section aria-labelledby="settings-password" className={accountPanel}>
      <h2 id="settings-password" className={accountPanelTitle}>Password</h2>
      {hasPassword ? (
        <form onSubmit={changePassword} className="mt-4 grid gap-4">
          <PasswordField id="current-password" name="currentPassword" label="Current password" autoComplete="current-password" disabled={pending} error={errorFor("current")} />
          <PasswordField id="settings-new-password" name="newPassword" label="New password" autoComplete="new-password" disabled={pending} error={errorFor("new")} />
          <PasswordField id="settings-confirm-password" name="confirmPassword" label="Confirm new password" confirms autoComplete="new-password" disabled={pending} error={errorFor("confirm")} />
          <Button type="submit" variant="outline" className={`justify-self-start ${accountOutlineAction}`} disabled={pending} focusableWhenDisabled>{pending ? "Saving…" : "Change password"}</Button>
        </form>
      ) : (
        <>
          <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>You sign in with Google and have no password yet. We can email you a link to add one.</p>
          <Button type="button" variant="outline" className={`mt-4 ${accountOutlineAction}`} disabled={pending} focusableWhenDisabled onClick={() => void emailLink()}>{pending ? "Sending…" : "Email me a link"}</Button>
        </>
      )}
      <p role="status" className="mt-3 text-sm text-emerald-900 empty:hidden">{done}</p>
      {errorFor("form") ? <FieldError className="mt-3">{errorFor("form")}</FieldError> : null}
    </section>
  );
}
