"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useNativeConstraints } from "@/components/auth/native-input-constraints";
import { OneTimeCodeField } from "@/components/auth/one-time-code-field";
import { authClient } from "@/lib/auth-client";
import {
  AUTH_PASSWORD_MAX_LENGTH,
  AUTH_PASSWORD_MIN_LENGTH,
} from "@/lib/auth-policy";
import { ownerSetupErrorMessage } from "@/lib/auth-ui";
import {
  OWNER_SETUP_CODE_LENGTH,
  OWNER_SETUP_CODE_MINUTES,
  OWNER_SETUP_COMPLETE_PATH,
  OWNER_SETUP_REQUEST_PATH,
  OWNER_SETUP_RESEND_SECONDS,
} from "@/lib/owner-setup-policy";

type Step = "details" | "code" | "done";

export function SignUpForm() {
  const [step, setStep] = useState<Step>("details");
  const [email, setEmail] = useState("");
  // Stays in this form until the code is right; the server never holds it before.
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<"send" | "check" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [canResend, setCanResend] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const emailConstraints = useNativeConstraints({ required: true });
  const passwordConstraints = useNativeConstraints({
    required: true,
    minLength: AUTH_PASSWORD_MIN_LENGTH,
    maxLength: AUTH_PASSWORD_MAX_LENGTH,
  });
  const invalid = error ? { type: "error" as const } : undefined;

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
    if (step === "done") doneRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (sentCount === 0) return;
    const timer = setTimeout(() => setCanResend(true), OWNER_SETUP_RESEND_SECONDS * 1_000);
    return () => clearTimeout(timer);
  }, [sentCount]);

  async function post(path: string, body: Record<string, string>): Promise<string | null> {
    try {
      const { error: refused } = await authClient.$fetch(path, { method: "POST", body });
      return refused ? ownerSetupErrorMessage(refused) : null;
    } catch {
      return ownerSetupErrorMessage({ status: 503 });
    }
  }

  async function sendCode(): Promise<boolean> {
    if (pending) return false;
    setPending("send");
    setError(null);
    setMessage(null);
    const failure = await post(OWNER_SETUP_REQUEST_PATH, { email: email.trim() });
    setPending(null);
    if (failure) {
      setError(failure);
      return false;
    }
    setCode("");
    setCanResend(false);
    setSentCount((count) => count + 1);
    return true;
  }

  async function onDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    if (await sendCode()) setStep("code");
  }

  async function onResend() {
    if (await sendCode()) {
      setMessage("If this is the owner's email, a new code is on its way. The old one no longer works.");
      codeRef.current?.focus();
    }
  }

  async function onCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending("check");
    setError(null);
    setMessage(null);
    const failure = await post(OWNER_SETUP_COMPLETE_PATH, { email: email.trim(), code, password });
    setPending(null);
    if (failure) {
      setError(failure);
      setCode("");
      codeRef.current?.focus();
      return;
    }
    setPassword("");
    setConfirmation("");
    setCode("");
    setStep("done");
  }

  const errorBanner = error ? <Banner role="alert" status="error" title={error} /> : null;

  if (step === "done") {
    return (
      <VStack gap={5}>
        <VStack gap={2}>
          <Heading level={2} ref={doneRef} tabIndex={-1} className="outline-none">Your account is ready</Heading>
          <Text as="p" color="secondary">
            Your email is confirmed and your password is saved. Sign in to start.
          </Text>
        </VStack>
        <Button label="Sign in" href="/login" variant="primary" width="100%" />
      </VStack>
    );
  }

  if (step === "code") {
    return (
      <form key="code" onSubmit={onCode}>
        <VStack gap={4}>
          <VStack gap={2}>
            <Heading level={2}>Check your email</Heading>
            <Text as="p" color="secondary">
              If {email.trim()} is the owner&apos;s email, we sent it a {OWNER_SETUP_CODE_LENGTH}-digit
              code. It works for {OWNER_SETUP_CODE_MINUTES} minutes.
            </Text>
          </VStack>
          <OneTimeCodeField
            id="owner-setup-code"
            label="Code from the email"
            description="No email? Check spam. You can ask for a new code after a minute."
            length={OWNER_SETUP_CODE_LENGTH}
            value={code}
            onChange={setCode}
            isInvalid={error !== null}
            isReadOnly={pending !== null}
            firstBoxRef={codeRef}
          />
          {errorBanner}
          {message ? <Banner role="status" status="info" title={message} /> : null}
          <Button
            type="submit"
            variant="primary"
            width="100%"
            isLoading={pending === "check"}
            label={pending === "check" ? "Checking…" : "Create account"}
          />
          <Button
            type="button"
            variant="ghost"
            width="100%"
            isLoading={pending === "send"}
            isDisabled={!canResend || pending === "check"}
            label="Send a new code"
            onClick={onResend}
          />
          <Button
            type="button"
            variant="ghost"
            width="100%"
            label="Change email or password"
            onClick={() => {
              if (pending) return;
              setError(null);
              setMessage(null);
              setCode("");
              setStep("details");
            }}
          />
        </VStack>
      </form>
    );
  }

  return (
    <form key="details" onSubmit={onDetails}>
      <VStack gap={4}>
        <TextInput
          ref={emailConstraints}
          id="email"
          htmlName="email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          placeholder="name@company.com"
          controlClassName="min-h-11"
        />
        <VStack gap={1}>
          <TextInput
            ref={passwordConstraints}
            id="new-password"
            htmlName="new-password"
            label="Password"
            type={passwordVisible ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            description={`Use ${AUTH_PASSWORD_MIN_LENGTH}–${AUTH_PASSWORD_MAX_LENGTH} characters.`}
            status={invalid}
            controlClassName="min-h-11"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            label={passwordVisible ? "Hide password" : "Show password"}
            onClick={() => setPasswordVisible((visible) => !visible)}
          />
        </VStack>
        <TextInput
          ref={passwordConstraints}
          id="confirm-password"
          htmlName="confirm-password"
          label="Confirm password"
          type={passwordVisible ? "text" : "password"}
          autoComplete="new-password"
          value={confirmation}
          onChange={setConfirmation}
          status={invalid}
          controlClassName="min-h-11"
        />
        {errorBanner}
        <Button
          type="submit"
          variant="primary"
          width="100%"
          isLoading={pending === "send"}
          label={pending === "send" ? "Sending…" : "Email me a code"}
        />
        <Button label="Back to sign in" href="/login" variant="ghost" width="100%" />
      </VStack>
    </form>
  );
}
