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

const failureMessages = {
  "sign-in": "Sign-in could not be completed. Please try again.",
  recover: "The reset link could not be requested. Please try again.",
} as const;

/** Only a refused password is a password problem; the rest must not blame it. */
function failureMessage(mode: keyof typeof failureMessages, status: number) {
  if (status === 429) return "Too many attempts. Wait a minute, then try again.";
  if (mode === "sign-in" && status === 401) return "Email or password is incorrect.";
  return failureMessages[mode];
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
  // It is also the only way to open an account; a password is added in Settings.
  const [usesPassword, setUsesPassword] = useState(false);
  const byCode = mode !== "recover" && !usesPassword;
  const [typed, setTyped] = useState<Readonly<{ email: string; name: string }> | null>(null);
  const [isCodeSent, setIsCodeSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  // Back from the code step, "Use a different email" is gone: go to the email.
  useEffect(() => {
    if (typed && !isCodeSent) emailRef.current?.focus();
  }, [typed, isCodeSent]);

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
        else {
          setTyped({ email, name });
          setIsCodeSent(true);
        }
        return;
      }

      const { error: refused } = await customerAuthClient.signIn.email({
        email,
        password: String(formData.get("password") ?? ""),
        callbackURL,
      });
      if (!refused) {
        // The header reads the session once, so it needs a full load.
        loadPage(callbackURL as `/${string}`);
      } else if (refused.code === "EMAIL_NOT_VERIFIED") {
        setUsesPassword(false);
        setError("Sign in with an email code to verify your email.");
      } else {
        setError(failureMessage("sign-in", refused.status));
      }
    } catch {
      setError(
        byCode
          ? customerSignInCodeFailureMessage("send", { status: 0 })
          : failureMessages[mode === "recover" ? "recover" : "sign-in"],
      );
    } finally {
      setPending(false);
    }
  }

  if (typed && isCodeSent) {
    return (
      <AccountCodeStep
        email={typed.email}
        name={typed.name}
        callbackURL={callbackURL}
        onChangeEmail={() => setIsCodeSent(false)}
      />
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
          <FormField id="account-name" name="name" label="Full name" autoComplete="name" maxLength={120} defaultValue={typed?.name} required disabled={!enabled || pending} />
        ) : null}

        <FormField ref={emailRef} id="account-email" name="email" label="Email address" type="email" autoComplete="email" inputMode="email" defaultValue={typed?.email} required disabled={!enabled || pending} />

        {mode !== "recover" && !byCode ? (
          <div className="grid justify-items-start gap-1">
            <PasswordField
              id="account-password"
              autoComplete="current-password"
              disabled={!enabled || pending}
            />
            {/* /account/recover is a 404 while customer accounts are off. */}
            {enabled ? (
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
                : "Send reset link"}
        </Button>

        {mode === "sign-in" && enabled ? (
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
