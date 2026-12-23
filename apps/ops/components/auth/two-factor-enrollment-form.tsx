"use client";

import { FormEvent, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useNativeConstraints } from "@/components/auth/native-input-constraints";
import { authClient } from "@/lib/auth-client";

/** Loaded only once setup starts; the page itself does not need it. */
const AuthenticatorQrCode = dynamic(
  () =>
    import("@/components/auth/authenticator-qr-code").then(
      (module) => module.AuthenticatorQrCode,
    ),
  { ssr: false, loading: () => <div className="size-48" /> },
);

type EnrollmentState = {
  backupCodes: string[];
  totpURI: string;
};

function errorMessage(error: { message?: string } | null): string {
  return error?.message || "That did not work. Check what you typed and try again.";
}

/** The key inside the setup link, in groups of four so it can be typed. */
function setupKey(totpURI: string): string {
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  return secret.match(/.{1,4}/g)?.join(" ") ?? "";
}

/**
 * Better Auth's official TOTP flow. Recovery codes are held in component state
 * only and never sent to a Server Action, stored in local storage, or logged.
 */
export function TwoFactorEnrollmentForm({
  enforced,
}: {
  enforced: boolean;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [enrollment, setEnrollment] = useState<EnrollmentState | null>(null);
  const [confirmedBackupCodes, setConfirmedBackupCodes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const passwordConstraints = useNativeConstraints({ required: true });
  const codeConstraints = useNativeConstraints({
    required: true,
    pattern: "[0-9]{6}",
    inputMode: "numeric",
  });
  const invalid = error ? { type: "error" as const } : undefined;

  async function startEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      const result = await authClient.twoFactor.enable({
        password,
        method: "totp",
      });
      if (result.error || !result.data) {
        setError(errorMessage(result.error));
        return;
      }
      if (result.data.method !== "totp") {
        setError("Setup could not start. Reload this page and try again.");
        return;
      }
      setEnrollment({
        backupCodes: result.data.backupCodes,
        totpURI: result.data.totpURI,
      });
      setPassword("");
    } catch {
      setError("Setup could not start. Check your internet and try again.");
    } finally {
      setPending(false);
    }
  }

  async function verifyEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enrollment || !confirmedBackupCodes) {
      setError("Save your recovery codes and tick the box first.");
      return;
    }

    setError(null);
    setPending(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({
        code: code.trim(),
        trustDevice: true,
      });
      if (result.error) {
        setError(errorMessage(result.error));
        return;
      }
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("We could not check the code. Check your internet and try again.");
    } finally {
      setPending(false);
    }
  }

  const errorBanner = error ? (
    <div role="alert">
      <Banner role="alert" status="error" title={error} />
    </div>
  ) : null;

  if (enrollment) {
    return (
      <form onSubmit={verifyEnrollment}>
        <VStack gap={5}>
          <Card variant="muted" padding={4}>
            <VStack gap={3}>
              <VStack gap={1}>
                <Heading level={3}>1. Add this account to your phone app</Heading>
                <Text as="p" color="secondary">
                  Install an authenticator app, such as Google Authenticator, and
                  scan this code with it. It shows only while this page is open.
                </Text>
              </VStack>
              <AuthenticatorQrCode uri={enrollment.totpURI} />
              <VStack gap={1}>
                <Text as="p" color="secondary">
                  Cannot scan it? Type this setup key in the app instead.
                </Text>
                <code className="block select-all break-words rounded-md border border-border bg-surface p-3 font-mono text-sm text-primary">
                  {setupKey(enrollment.totpURI)}
                </code>
              </VStack>
            </VStack>
          </Card>

          <Card variant="yellow" padding={4}>
            <VStack gap={3}>
              <VStack gap={1}>
                <Heading level={3}>2. Save your recovery codes</Heading>
                <Text as="p" color="secondary">
                  If you lose your phone, sign in with one of these. Each works
                  once. They are not shown again.
                </Text>
              </VStack>
              <ul className="grid grid-cols-2 gap-2 font-mono text-sm text-primary sm:grid-cols-3">
                {enrollment.backupCodes.map((backupCode) => (
                  <li
                    key={backupCode}
                    className="rounded-md bg-surface px-2 py-1"
                  >
                    {backupCode}
                  </li>
                ))}
              </ul>
              <div className="flex min-h-11 items-center">
                <CheckboxInput
                  label="I have saved every recovery code somewhere safe."
                  value={confirmedBackupCodes}
                  onChange={setConfirmedBackupCodes}
                />
              </div>
            </VStack>
          </Card>

          <TextInput
            ref={codeConstraints}
            id="totp-code"
            htmlName="totp-code"
            label="3. Type the 6-digit code from the app"
            autoComplete="one-time-code"
            value={code}
            onChange={(value) => setCode(value.replace(/\D/g, ""))}
            status={invalid}
            controlClassName="min-h-11"
          />

          {errorBanner}

          <HStack justify="start">
            <Button
              type="submit"
              variant="primary"
              isLoading={pending}
              isDisabled={!confirmedBackupCodes}
              label={pending ? "Checking…" : "Finish setup"}
            />
          </HStack>
        </VStack>
      </form>
    );
  }

  return (
    <form onSubmit={startEnrollment}>
      <VStack gap={4}>
        <TextInput
          ref={passwordConstraints}
          id="two-factor-password"
          htmlName="password"
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          status={invalid}
          controlClassName="min-h-11"
        />
        {errorBanner}
        <HStack justify="start">
          <Button
            type="submit"
            variant="primary"
            isLoading={pending}
            label={
              pending
                ? "Preparing…"
                : enforced
                  ? "Set up sign-in codes to continue"
                  : "Set up sign-in codes"
            }
          />
        </HStack>
      </VStack>
    </form>
  );
}
