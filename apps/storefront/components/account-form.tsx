"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@perfume-aura/ui/components/alert";
import { Button } from "@perfume-aura/ui/components/button";
import { FieldGroup, FieldSeparator } from "@perfume-aura/ui/components/field";
import { Spinner } from "@perfume-aura/ui/components/spinner";
import { customerSignInCodeFailureMessage } from "@/lib/customer-sign-in-code";
import { loadPage } from "@/lib/load-page";
import { AccountCodeStep } from "./account-code-step";
import { FormError, FormField, FormStatus } from "./form-field";
import { linkActionClass, mainActionClass, textLinkClass } from "./link-styles";
import { PasswordField } from "./password-field";

const genericRecoveryMessage =
  "If this email has an account, a reset link is on its way.";
const GoogleSignInButton = dynamic(() =>
  import("./google-sign-in-button").then(
    (module) => module.GoogleSignInButton,
  ),
);

type AccountFormMode = "sign-in" | "register" | "recover";

const failureMessages: Readonly<Record<AccountFormMode, string>> = {
  "sign-in": "Sign-in could not be completed. Please try again.",
  register: "Account creation could not be completed. Check your details and try again.",
  recover: "The reset link could not be requested. Please try again.",
};

/** Only a refused password is a password problem; the rest must not blame it. */
function failureMessage(mode: AccountFormMode, status: number) {
  if (status === 429) return "Too many attempts. Wait a minute, then try again.";
  if (mode === "sign-in" && status === 401) return "Email or password is incorrect.";
  return failureMessages[mode];
}

function maskEmail(email: string) {
  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) return email;
  const visible = localPart.slice(0, Math.min(2, localPart.length));
  return `${visible}${"•".repeat(Math.max(2, localPart.length - visible.length))}@${domain}`;
}

function LegalLinks() {
  return (
    <>
      you agree to the <Link href="/terms" className={textLinkClass}>Terms</Link> and acknowledge the <Link href="/privacy" className={textLinkClass}>Privacy Policy</Link>.
    </>
  );
}

export function AccountForm({
  mode,
  enabled,
  providers,
  googleClientId,
  callbackURL = "/account",
  notice,
}: Readonly<{
  mode: AccountFormMode;
  enabled: boolean;
  providers: Readonly<{ google: boolean }>;
  googleClientId: string | null;
  callbackURL?: string;
  notice?: string;
}>) {
  const register = mode === "register";
  // A code proves the email and needs nothing remembered, so it comes first.
  const [usesPassword, setUsesPassword] = useState(false);
  const byCode = mode !== "recover" && !usesPassword;
  const [codeSentTo, setCodeSentTo] = useState<Readonly<{ email: string; name: string }> | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(
    null,
  );
  const verificationPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (verificationEmail) verificationPanelRef.current?.focus();
  }, [verificationEmail]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enabled) return;
    setPending(true);
    setError(null);
    setMessage(null);
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();

    try {
      const { customerAuthClient } = await import("@/lib/customer-auth-client");
      if (mode === "recover") {
        const { error: refused } = await customerAuthClient.requestPasswordReset({
          email,
          redirectTo: `${window.location.origin}/account/recover`,
        });
        if (refused) setError(failureMessage(mode, refused.status));
        else setMessage(genericRecoveryMessage);
        return;
      }

      const name = String(formData.get("name") ?? "").trim();
      if (byCode) {
        const { error: refused } = await customerAuthClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
        if (refused) setError(customerSignInCodeFailureMessage("send", refused));
        else setCodeSentTo({ email, name });
        return;
      }

      const result = register
        ? await customerAuthClient.signUp.email({
            name,
            email,
            password: String(formData.get("password") ?? ""),
            callbackURL,
          })
        : await customerAuthClient.signIn.email({
            email,
            password: String(formData.get("password") ?? ""),
            callbackURL,
          });

      if (result.error) {
        if (!register && result.error.code === "EMAIL_NOT_VERIFIED") {
          setVerificationEmail(email);
          return;
        }
        setError(failureMessage(mode, result.error.status));
        return;
      }

      if (register) {
        setVerificationEmail(email);
      } else {
        // The header reads the session once, so it needs a full load.
        loadPage(callbackURL as `/${string}`);
      }
    } catch {
      setError(byCode ? customerSignInCodeFailureMessage("send", { status: 0 }) : failureMessages[mode]);
    } finally {
      setPending(false);
    }
  }

  async function resendVerificationEmail() {
    if (!enabled || !verificationEmail) return;
    setPending(true);
    setError(null);
    setMessage(null);

    try {
      const { customerAuthClient } = await import("@/lib/customer-auth-client");
      const result = await customerAuthClient.sendVerificationEmail({
        email: verificationEmail,
        callbackURL,
      });
      if (result.error) {
        setError(
          result.error.status === 429
            ? failureMessage("register", 429)
            : "The verification email could not be sent. Please try again.",
        );
        return;
      }
      setMessage("If this email still needs verifying, a new link is on its way.");
    } catch {
      setError("The verification email could not be sent. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (codeSentTo) {
    return (
      <AccountCodeStep
        email={codeSentTo.email}
        name={codeSentTo.name}
        callbackURL={callbackURL}
        onChangeEmail={() => setCodeSentTo(null)}
      />
    );
  }

  if (verificationEmail) {
    return (
      <div ref={verificationPanelRef} tabIndex={-1} className="grid gap-4 outline-none">
        <div role="status" className="grid gap-2 text-sm leading-6 text-muted-foreground">
          <h2 className="text-lg font-semibold text-foreground">Check your email</h2>
          <p>
            {register ? "If this email is new to us, we sent a verification link to " : "We sent a verification link to "}
            <strong className="break-words text-foreground">{maskEmail(verificationEmail)}</strong>. Open it, then sign in.
          </p>
          {register ? (
            // The server never says that an email is taken, and sends it nothing.
            <p>
              Already have an account? <Link href="/account/sign-in" className={textLinkClass}>Sign in</Link> or <Link href="/account/recover" className={textLinkClass}>reset your password</Link>.
            </p>
          ) : null}
        </div>
        <FormError>{error}</FormError>
        <FormStatus>{message}</FormStatus>
        <Button
          type="button"
          variant="outline"
          className={mainActionClass}
          disabled={pending}
          focusableWhenDisabled={pending}
          onClick={resendVerificationEmail}
        >
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending ? "Sending…" : "Resend verification email"}
        </Button>
        <Button
          type="button"
          variant="link"
          className={linkActionClass}
          onClick={() => {
            setVerificationEmail(null);
            setError(null);
            setMessage(null);
          }}
        >
          Use a different email
        </Button>
      </div>
    );
  }

  const showGooglePreview = mode !== "recover" && !enabled;
  const showGoogle =
    mode !== "recover" &&
    enabled &&
    providers.google &&
    Boolean(googleClientId);

  return (
    <form
      onSubmit={onSubmit}
      aria-describedby={!enabled ? "auth-availability" : undefined}
    >
      <FieldGroup className="gap-4">
        {notice ? <Alert role="note"><AlertDescription className="text-foreground">{notice}</AlertDescription></Alert> : null}

        {!enabled ? (
          <Alert role="note" id="auth-availability">
            <AlertDescription className="text-foreground">Accounts are not open yet. You can order through WhatsApp.</AlertDescription>
          </Alert>
        ) : null}

        {showGooglePreview ? (
          <Button type="button" variant="outline" disabled className={mainActionClass}>Continue with Google</Button>
        ) : null}
        {showGoogle && googleClientId ? (
          <GoogleSignInButton
            clientId={googleClientId}
            callbackURL={callbackURL}
          />
        ) : null}

        {showGooglePreview || showGoogle ? (
          <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">or continue with email</FieldSeparator>
        ) : null}

        {register ? (
          <FormField id="account-name" name="name" label="Full name" autoComplete="name" maxLength={120} required disabled={!enabled || pending} />
        ) : null}

        <FormField id="account-email" name="email" label="Email address" type="email" autoComplete="email" inputMode="email" required disabled={!enabled || pending} />

        {mode !== "recover" && !byCode ? (
          <div className="grid justify-items-start gap-1">
            <PasswordField
              id="account-password"
              autoComplete={register ? "new-password" : "current-password"}
              disabled={!enabled || pending}
            />
            {/* /account/recover is a 404 while customer accounts are off. */}
            {mode === "sign-in" && enabled ? (
              <Link href="/account/recover" className={`inline-flex min-h-11 items-center text-sm ${textLinkClass}`}>Forgot password?</Link>
            ) : null}
          </div>
        ) : null}

        <FormError>{error}</FormError>
        <FormStatus>{message}</FormStatus>

        <Button
          type="submit"
          className={mainActionClass}
          disabled={!enabled || pending}
          focusableWhenDisabled={pending}
        >
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending
            ? "Please wait…"
            : byCode
              ? "Email me a code"
              : mode === "sign-in"
                ? "Sign in"
                : mode === "register"
                  ? "Create account"
                  : "Send reset link"}
        </Button>

        {mode !== "recover" && enabled ? (
          <Button
            type="button"
            variant="link"
            className={linkActionClass}
            disabled={pending}
            onClick={() => {
              setUsesPassword((current) => !current);
              setError(null);
            }}
          >
            {byCode ? "Use a password instead" : "Email me a code instead"}
          </Button>
        ) : null}

        {mode === "sign-in" && enabled && (byCode || showGoogle) ? (
          <p className="text-xs leading-5 text-muted-foreground">
            New here? Your account is created when you {byCode ? "sign in" : "continue with Google"}. By continuing, <LegalLinks />
          </p>
        ) : null}
        {register ? (
          <p className="text-xs leading-5 text-muted-foreground">By creating an account, <LegalLinks /></p>
        ) : null}
      </FieldGroup>
    </form>
  );
}
