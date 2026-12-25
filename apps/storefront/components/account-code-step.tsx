"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { FieldGroup } from "@perfume-aura/ui/components/field";
import { Spinner } from "@perfume-aura/ui/components/spinner";
import {
  customerSignInCodeFailureMessage,
  customerSignInCodeLength,
  customerSignInCodeMinutes,
} from "@/lib/customer-sign-in-code";
import { loadPage } from "@/lib/load-page";
import { FormField, FormStatus } from "./form-field";
import { linkActionClass, mainActionClass } from "./link-styles";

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
      <FieldGroup className="gap-4">
        <div>
          <h2 className="text-lg font-semibold">Check your email</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            We sent a {customerSignInCodeLength}-digit code to <strong className="break-words text-foreground">{email}</strong>. It works for {customerSignInCodeMinutes} minutes.
          </p>
        </div>
        <FormField
          ref={codeRef}
          id="account-code"
          name="code"
          label="Sign-in code"
          value={code}
          // A pasted code may carry spaces, so the length is not left to maxLength.
          onChange={(event) => setCode(event.target.value.replace(/\D/gu, "").slice(0, customerSignInCodeLength))}
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern={`[0-9]{${customerSignInCodeLength}}`}
          title={`${customerSignInCodeLength} digits`}
          error={error}
          hint="No email? Check spam or send a new code."
          inputClassName="h-16 text-2xl font-semibold tracking-[0.35em]"
          required
          readOnly={pending !== null}
        />
        <FormStatus>{message}</FormStatus>
        <Button type="submit" className={mainActionClass} disabled={pending !== null} focusableWhenDisabled>
          {pending === "check" ? <Spinner data-icon="inline-start" /> : null}
          {pending === "check" ? "Signing in…" : "Sign in"}
        </Button>
        <div className="flex flex-wrap gap-x-6">
          <Button type="button" variant="link" className={linkActionClass} disabled={pending !== null} focusableWhenDisabled onClick={resend}>
            {pending === "resend" ? "Sending…" : "Send a new code"}
          </Button>
          <Button type="button" variant="link" className={linkActionClass} disabled={pending !== null} onClick={onChangeEmail}>
            Use a different email
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
