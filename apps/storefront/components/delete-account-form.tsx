"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { Spinner } from "@perfume-aura/ui/components/spinner";
import { deleteCustomer } from "@/lib/customer-auth-client";
import { loadPage } from "@/lib/load-page";
import { reportStorefrontHandledError } from "@/lib/observability-log";
import { resetStorefrontPostHog } from "@/lib/posthog-client";
import { FormError } from "./form-field";
import { linkActionClass, mainActionClass } from "./link-styles";

function errorField(error: unknown, field: "code" | "status"): unknown {
  return typeof error === "object" && error !== null && field in error
    ? (error as Record<string, unknown>)[field]
    : undefined;
}

/** Deletes the account once the customer confirms on the page their email opened. */
export function DeleteAccountForm({ token }: Readonly<{ token: string }>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  // The link is a one-time secret: keep it out of history, bookmarks and analytics.
  useEffect(() => window.history.replaceState(window.history.state, "", "/account/delete"), []);

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      const result = await deleteCustomer(token);
      if (!result.error) {
        try {
          Sentry.setUser(null);
          await resetStorefrontPostHog();
        } catch (failure: unknown) {
          reportStorefrontHandledError(failure, "customer.account_action");
        }
        // A full load, so the header forgets the account.
        loadPage("/");
        return;
      }
      if (errorField(result.error, "code") === "INVALID_TOKEN") setExpired(true);
      else setError(errorField(result.error, "status") === 429
        ? "Too many attempts. Wait a minute, then try again."
        : "Your account could not be deleted. Please try again.");
    } catch {
      setError("Your account could not be deleted. Check your connection and try again.");
    }
    setPending(false);
  }

  if (expired) {
    return (
      <div className="grid max-w-xl justify-items-start gap-2">
        <FormError>This link does not work. Nothing was deleted.</FormError>
        <Button render={<Link href="/account/settings" />} nativeButton={false} variant="link" className={linkActionClass}>Get a new link in Settings</Button>
      </div>
    );
  }

  return (
    <div className="grid max-w-xl gap-6">
      <ul className="list-disc space-y-2 pl-5 leading-7 text-muted-foreground">
        <li>Your sign-in, name and addresses are deleted. This cannot be undone.</li>
        <li>Your orders leave this account. We keep their records where the law requires it.</li>
        <li>An order on its way still arrives.</li>
      </ul>
      <FormError>{error}</FormError>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button type="button" variant="destructive" className={mainActionClass} disabled={pending} focusableWhenDisabled={pending} onClick={confirm}>
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending ? "Deleting…" : "Delete my account"}
        </Button>
        <Button render={<Link href="/account/settings" />} nativeButton={false} variant="link" className={linkActionClass}>Keep my account</Button>
      </div>
    </div>
  );
}
