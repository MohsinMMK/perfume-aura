"use client";

import { FormEvent, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useNativeConstraints } from "@/components/auth/native-input-constraints";
import { authClient } from "@/lib/auth-client";
import { requestResetErrorMessage } from "@/lib/auth-ui";

const GENERIC_RESET_MESSAGE =
  "If that email has an account, a link is on its way. It can take a few minutes.";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailConstraints = useNativeConstraints({
    required: true,
    maxLength: 320,
  });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const result = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo: `${window.location.origin}/reset-password`,
      });
      // Unknown addresses and mail failures also answer with success, so an
      // error only means that the request itself did not go through.
      if (result.error) {
        setError(requestResetErrorMessage(result.error));
        return;
      }
      setEmail("");
      setSubmitted(true);
    } catch {
      setError(requestResetErrorMessage(null));
    } finally {
      setPending(false);
    }
  }

  if (submitted) {
    return (
      <VStack gap={5}>
        <div role="status" aria-live="polite">
          <Text as="p" color="secondary">
            {GENERIC_RESET_MESSAGE}
          </Text>
        </div>
        <Button
          label="Back to sign in"
          href="/login"
          variant="secondary"
          width="100%"
        />
      </VStack>
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <VStack gap={4}>
        <TextInput
          ref={emailConstraints}
          id="reset-email"
          htmlName="email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          description="The one you sign in with."
          controlClassName="min-h-11"
        />

        {error ? (
          <div role="alert">
            <Text as="p" className="text-error">
              {error}
            </Text>
          </div>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          width="100%"
          isLoading={pending}
          label={pending ? "Sending…" : "Send link"}
        />

        <Button
          label="Back to sign in"
          href="/login"
          variant="ghost"
          width="100%"
        />
      </VStack>
    </form>
  );
}
