"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";
import { Spinner } from "@perfume-aura/ui/components/spinner";
import { customerSignInCodeFailureMessage } from "@/lib/customer-sign-in-code";
import { loadPage } from "@/lib/load-page";
import { AccountCodeStep } from "./account-code-step";
import { accountTextLink } from "./account-styles";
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

function PreviewGoogleButton() {
  return (
    <button
      type="button"
      disabled
      className="flex min-h-12 w-full cursor-not-allowed items-center justify-center gap-3 rounded-[var(--aura-radius)] border border-black/25 bg-transparent px-4 text-sm font-semibold text-[var(--aura-text-muted-on-ivory)]"
    >
      <span aria-hidden="true" className="text-base font-bold">G</span>
      Continue with Google
    </button>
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
      <div
        ref={verificationPanelRef}
        tabIndex={-1}
        className="grid gap-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ink)]"
        role="status"
        aria-live="polite"
      >
        <div className="border-y border-black/20 py-5">
          <h2 className="text-xl font-semibold">Check your email</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--aura-text-muted-on-ivory)]">
            {register ? "If this email is new to us, we sent a verification link to " : "We sent a verification link to "}
            <strong className="text-[var(--aura-ink)]">{maskEmail(verificationEmail)}</strong>. Verify your email, then return to sign in.
          </p>
          {register ? (
            // The server never says that an email is taken, and sends it nothing.
            <p className="mt-2 text-sm leading-6 text-[var(--aura-text-muted-on-ivory)]">
              Already have an account? <Link href="/account/sign-in" className="font-semibold text-[var(--aura-ink)] underline underline-offset-4">Sign in</Link> or <Link href="/account/recover" className="font-semibold text-[var(--aura-ink)] underline underline-offset-4">reset your password</Link>.
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-12 rounded-[var(--aura-radius)] border-black/25 bg-transparent text-[var(--aura-ink)] hover:bg-black/5"
          disabled={pending}
          focusableWhenDisabled={pending}
          onClick={resendVerificationEmail}
        >
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending ? "Sending…" : "Resend verification email"}
        </Button>
        <button
          type="button"
          className="min-h-11 justify-self-start text-sm font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ink)]"
          onClick={() => {
            setVerificationEmail(null);
            setError(null);
            setMessage(null);
          }}
        >
          Use a different email
        </button>
        {error ? <FieldError>{error}</FieldError> : null}
        {message ? <p className="text-sm text-emerald-900">{message}</p> : null}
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
      <FieldGroup className="gap-5">
        {notice ? (
          <p className="rounded-[var(--aura-radius)] border border-[var(--aura-brass)]/55 bg-black/[0.025] px-4 py-3 text-sm leading-6">
            {notice}
          </p>
        ) : null}

        {!enabled ? (
          <p
            id="auth-availability"
            className="rounded-[var(--aura-radius)] bg-black/[0.055] px-4 py-3 text-sm leading-6"
          >
            Accounts are not open yet. You can order through WhatsApp.
          </p>
        ) : null}

        {showGooglePreview ? <PreviewGoogleButton /> : null}
        {showGoogle && googleClientId ? (
          <GoogleSignInButton
            clientId={googleClientId}
            callbackURL={callbackURL}
          />
        ) : null}

        {showGooglePreview || showGoogle ? (
          <div className="flex items-center gap-3 text-xs font-semibold text-[var(--aura-text-muted-on-ivory)]">
            <span className="h-px flex-1 bg-black/20" />
            <span>or continue with email</span>
            <span className="h-px flex-1 bg-black/20" />
          </div>
        ) : null}

        {register ? (
          <Field>
            <FieldLabel htmlFor="account-name" className="text-sm font-semibold">
              Full name
            </FieldLabel>
            <Input
              id="account-name"
              name="name"
              autoComplete="name"
              className="min-h-13 rounded-[var(--aura-radius)] border-black/25 bg-transparent px-4 text-[var(--aura-ink)] placeholder:text-[#6f675d] focus-visible:border-[var(--aura-ink)] focus-visible:ring-black/15"
              required
              disabled={!enabled || pending}
            />
          </Field>
        ) : null}

        <Field>
          <FieldLabel htmlFor="account-email" className="text-sm font-semibold">
            Email address
          </FieldLabel>
          <Input
            id="account-email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            className="min-h-13 rounded-[var(--aura-radius)] border-black/25 bg-transparent px-4 text-[var(--aura-ink)] placeholder:text-[#6f675d] focus-visible:border-[var(--aura-ink)] focus-visible:ring-black/15"
            required
            disabled={!enabled || pending}
          />
        </Field>

        {mode !== "recover" && !byCode ? (
          <PasswordField
            id="account-password"
            autoComplete={register ? "new-password" : "current-password"}
            disabled={!enabled || pending}
            // /account/recover is a 404 while customer accounts are off.
            labelAction={mode === "sign-in" && enabled ? (
              <Link
                href="/account/recover"
                className="-my-2.5 inline-flex min-h-11 items-center text-sm font-medium text-[var(--aura-text-muted-on-ivory)] underline-offset-4 hover:text-[var(--aura-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ink)]"
              >
                Forgot password?
              </Link>
            ) : null}
          />
        ) : null}

        {mode === "sign-in" && enabled && (byCode || showGoogle) ? (
          <p className="text-xs leading-5 text-[var(--aura-text-muted-on-ivory)]">
            New here? Your account is created when you {byCode ? "sign in" : "continue with Google"}. By continuing, you agree to the <Link href="/terms" className="font-semibold underline underline-offset-4">Terms</Link> and acknowledge the <Link href="/privacy" className="font-semibold underline underline-offset-4">Privacy Policy</Link>.
          </p>
        ) : null}

        {register ? (
          <p className="text-xs leading-5 text-[var(--aura-text-muted-on-ivory)]">
            By creating an account, you agree to the <Link href="/terms" className="font-semibold underline underline-offset-4">Terms</Link> and acknowledge the <Link href="/privacy" className="font-semibold underline underline-offset-4">Privacy Policy</Link>.
          </p>
        ) : null}

        <Button
          type="submit"
          className="min-h-13 rounded-[var(--aura-radius)] bg-[var(--aura-ink)] px-5 text-[var(--aura-ivory)] hover:bg-black focus-visible:border-[var(--aura-ink)] focus-visible:ring-black/25"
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
          <button
            type="button"
            className={`${accountTextLink} justify-self-start text-sm`}
            disabled={pending}
            onClick={() => {
              setUsesPassword((current) => !current);
              setError(null);
            }}
          >
            {byCode ? "Use a password instead" : "Email me a code instead"}
          </button>
        ) : null}

        {error ? <FieldError>{error}</FieldError> : null}
        {message ? (
          <p className="rounded-[var(--aura-radius)] bg-emerald-900/10 px-4 py-3 text-sm leading-6 text-emerald-950" role="status">
            {message}
          </p>
        ) : null}
      </FieldGroup>
    </form>
  );
}
