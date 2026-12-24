"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";
import { Spinner } from "@perfume-aura/ui/components/spinner";
import {
  customerSignInCodeFailureMessage,
  customerSignInCodeLength,
  customerSignInCodeMinutes,
} from "@/lib/customer-sign-in-code";
import { loadPage } from "@/lib/load-page";
import { accountInput, accountMuted, accountSolidAction, accountTextLink } from "./account-styles";

const connectionMessage = "That did not work. Check your connection and try again.";

/** The second step of signing in by email: type the code we just sent. */
export function AccountCodeStep({
  email,
  name,
  callbackURL,
  onChangeEmail,
}: Readonly<{
  email: string;
  /** Used only when the code creates a new account. */
  name: string;
  callbackURL: string;
  onChangeEmail: () => void;
}>) {
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<"check" | "resend" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    codeRef.current?.focus();
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending("check");
    setError(null);
    setMessage(null);
    try {
      const { customerAuthClient } = await import("@/lib/customer-auth-client");
      const { error: refused } = await customerAuthClient.signIn.emailOtp({
        email,
        otp: code,
        ...(name ? { name } : {}),
      });
      if (!refused) {
        // The header reads the session once, so it needs a full load.
        loadPage(callbackURL as `/${string}`);
        return;
      }
      setError(customerSignInCodeFailureMessage("check", refused));
      codeRef.current?.select();
    } catch {
      setError(connectionMessage);
    }
    setPending(null);
  }

  async function resend() {
    if (pending) return;
    setPending("resend");
    setError(null);
    setMessage(null);
    try {
      const { customerAuthClient } = await import("@/lib/customer-auth-client");
      const { error: refused } = await customerAuthClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
      if (refused) {
        setError(customerSignInCodeFailureMessage("send", refused));
      } else {
        setCode("");
        setMessage("We sent a new code. The old one no longer works.");
        codeRef.current?.focus();
      }
    } catch {
      setError(connectionMessage);
    } finally {
      setPending(null);
    }
  }

  return (
    <form onSubmit={signIn}>
      <FieldGroup className="gap-5">
        <div>
          <h2 className="text-xl font-semibold">Check your email</h2>
          <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>
            We sent a {customerSignInCodeLength}-digit code to <strong className="break-words text-[var(--aura-ink)]">{email}</strong>. It works for {customerSignInCodeMinutes} minutes.
          </p>
        </div>
        <Field data-invalid={Boolean(error) || undefined}>
          <FieldLabel htmlFor="account-code" className="text-sm font-semibold">Sign-in code</FieldLabel>
          <Input
            ref={codeRef}
            id="account-code"
            name="code"
            value={code}
            // A pasted code may carry spaces, so the length is not left to maxLength.
            onChange={(event) => setCode(event.target.value.replace(/\D/gu, "").slice(0, customerSignInCodeLength))}
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern={`[0-9]{${customerSignInCodeLength}}`}
            title={`${customerSignInCodeLength} digits`}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? "account-code-error account-code-hint" : "account-code-hint"}
            className={`${accountInput} min-h-14 text-center text-2xl font-semibold tracking-[0.35em] md:text-2xl`}
            required
            readOnly={pending !== null}
          />
          {error ? <FieldError id="account-code-error">{error}</FieldError> : null}
          <FieldDescription id="account-code-hint" className={accountMuted}>
            No email? Check spam or send a new code.
          </FieldDescription>
        </Field>
        <Button type="submit" className={`min-h-13 ${accountSolidAction}`} disabled={pending !== null} focusableWhenDisabled>
          {pending === "check" ? <Spinner data-icon="inline-start" /> : null}
          {pending === "check" ? "Signing in…" : "Sign in"}
        </Button>
        <div className="flex flex-wrap gap-x-6 text-sm">
          <button type="button" className={accountTextLink} disabled={pending !== null} onClick={resend}>
            {pending === "resend" ? "Sending…" : "Send a new code"}
          </button>
          <button type="button" className={accountTextLink} disabled={pending !== null} onClick={onChangeEmail}>
            Use a different email
          </button>
        </div>
        <p role="status" className="text-sm text-emerald-900 empty:hidden">{message}</p>
      </FieldGroup>
    </form>
  );
}
