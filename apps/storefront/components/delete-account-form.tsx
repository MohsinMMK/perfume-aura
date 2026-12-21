"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { FieldError } from "@perfume-aura/ui/components/field";
import { Spinner } from "@perfume-aura/ui/components/spinner";
import { deleteCustomer } from "@/lib/customer-auth-client";
import { loadPage } from "@/lib/load-page";
import { reportStorefrontHandledError } from "@/lib/observability-log";
import { resetStorefrontPostHog } from "@/lib/posthog-client";
import { accountMuted, accountTextLink } from "./account-styles";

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
      <div role="alert" className="mt-8 max-w-xl text-sm leading-6">
        <p>This link has expired, was already used, or belongs to a different account. Nothing was deleted.</p>
        <Link href="/account/settings" className={accountTextLink}>Ask for a new link in Settings</Link>
      </div>
    );
  }

  return (
    <div className="mt-8 max-w-xl">
      <ul className={`list-disc space-y-2 pl-5 text-sm leading-6 ${accountMuted}`}>
        <li>Your sign-in, name and saved addresses are deleted. This cannot be undone.</li>
        <li>Your orders leave this account. We keep their records where the law requires it.</li>
        <li>An order on its way still arrives.</li>
      </ul>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button type="button" variant="destructive" className="min-h-12 rounded-[var(--aura-radius)] px-6" disabled={pending} focusableWhenDisabled={pending} onClick={confirm}>
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {pending ? "Deleting…" : "Delete my account"}
        </Button>
        <Link href="/account/settings" className={accountTextLink}>Keep my account</Link>
      </div>
      {error ? <FieldError className="mt-3">{error}</FieldError> : null}
    </div>
  );
}
