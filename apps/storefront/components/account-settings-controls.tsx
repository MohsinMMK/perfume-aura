"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { customerAuthClient, signOutCustomer } from "@/lib/customer-auth-client";
import {
  customerGoogleLinkErrorCallbackURL,
  customerGoogleLinkedCallbackURL,
} from "@/lib/customer-auth-link-policy";
import {
  getStorefrontPostHog,
  resetStorefrontPostHog,
} from "@/lib/posthog-client";
import { loadPage } from "@/lib/load-page";
import { reportStorefrontHandledError } from "@/lib/observability-log";
import {
  accountMuted,
  accountOutlineAction,
  accountPanel,
  accountPanelTitle,
} from "./account-styles";


function assertCustomerAuthActionSucceeded(result: unknown): void {
  if (
    typeof result === "object" &&
    result !== null &&
    "error" in result &&
    result.error
  ) {
    throw new Error("Customer authentication action was rejected");
  }
}

export function AccountSettingsControls({
  enabled,
  googleAvailable,
  googleConnected,
  hasPassword,
  linkError,
  linkedNotice,
}: Readonly<{
  enabled: boolean;
  googleAvailable: boolean;
  googleConnected: boolean;
  hasPassword: boolean;
  linkError: string | null;
  linkedNotice: string | null;
}>) {
  const session = customerAuthClient.useSession();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const customerUserId = session.data?.user?.id;

  useEffect(() => {
    if (!enabled || !customerUserId) return;
    Sentry.setUser({ id: customerUserId });
    Sentry.setTag("application", "storefront");
    void getStorefrontPostHog().then((posthog) => {
      posthog?.identify(customerUserId, { application: "storefront" });
    }).catch((error: unknown) => {
      Sentry.captureException(error, {
        tags: { application: "storefront", integration: "posthog-identify" },
      });
    });
  }, [customerUserId, enabled]);

  // The page redirects signed-out visitors before rendering these controls.
  if (!enabled) return <p className={`mt-6 text-sm ${accountMuted}`}>Customer account controls are release-gated.</p>;

  async function run(action: () => Promise<unknown>, success: string | null) {
    setPending(true);
    setMessage(null);
    try {
      const result = await action();
      assertCustomerAuthActionSucceeded(result);
      if (success) setMessage(success);
    } catch (error: unknown) {
      reportStorefrontHandledError(error, "customer.account_action");
      setMessage("The account action could not be completed.");
    } finally {
      setPending(false);
    }
  }

  const connectGoogle = () =>
    run(
      () =>
        customerAuthClient.linkSocial({
          provider: "google",
          callbackURL: customerGoogleLinkedCallbackURL,
          errorCallbackURL: customerGoogleLinkErrorCallbackURL,
        }),
      null,
    );

  const signOut = () =>
    run(async () => {
      const result = await signOutCustomer();
      assertCustomerAuthActionSucceeded(result);
      try {
        Sentry.setUser(null);
        await resetStorefrontPostHog();
      } catch (error: unknown) {
        reportStorefrontHandledError(error, "customer.account_action");
      }
      // A full load, so the header stops showing the signed-in menu.
      loadPage("/");
    }, "Signed out.");

  return (
    <div className="grid gap-4">
      {googleAvailable ? (
        <div className={accountPanel}>
          <h2 className={accountPanelTitle}>Connected sign-in</h2>
          {googleConnected ? (
            <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>{hasPassword ? "Google is connected. You can sign in with Google or with your email and password." : "Google is connected. It is how you sign in."}</p>
          ) : (
            <>
              <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>Connect Google to sign in with one tap. Choose the Google account that uses the same email as this account.</p>
              <Button type="button" variant="outline" className={`mt-4 ${accountOutlineAction}`} disabled={pending} focusableWhenDisabled={pending} onClick={connectGoogle}>Connect Google</Button>
            </>
          )}
          {linkError ? <p role="alert" className="mt-3 text-sm text-red-800">{linkError}</p> : null}
          {linkedNotice ? <p role="status" className="mt-3 text-sm text-emerald-900">{linkedNotice}</p> : null}
        </div>
      ) : null}
      <div className={accountPanel}>
        <h2 className={accountPanelTitle}>Where you are signed in</h2>
        <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>Sign out every other phone or computer, or this one.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button type="button" variant="outline" className={accountOutlineAction} disabled={pending} focusableWhenDisabled={pending} onClick={() => run(() => customerAuthClient.revokeOtherSessions(), "Your other devices are signed out.")}>Sign out other devices</Button>
          <Button type="button" variant="outline" className={accountOutlineAction} disabled={pending} focusableWhenDisabled={pending} onClick={signOut}>Sign out</Button>
        </div>
      </div>
      <div className="rounded-[var(--aura-radius)] border border-red-900/25 p-5">
        <h2 className={accountPanelTitle}>Delete account</h2>
        <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>We email you a link to confirm. Order records are kept where the law requires it.</p>
        <Button type="button" variant="destructive" className="mt-4 min-h-11 rounded-[var(--aura-radius)] px-4" disabled={pending} focusableWhenDisabled={pending} onClick={() => run(() => customerAuthClient.deleteUser(), "Check your email for a link to confirm. It works once, for one hour.")}>Request account deletion</Button>
      </div>
      {message ? <p role="status" className="text-sm">{message}</p> : null}
    </div>
  );
}
