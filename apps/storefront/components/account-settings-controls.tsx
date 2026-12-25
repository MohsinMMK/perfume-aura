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
import { customerEmailLimitCode } from "@/lib/customer-sign-in-code";
import { loadPage } from "@/lib/load-page";
import { reportStorefrontHandledError } from "@/lib/observability-log";
import { FormError, FormStatus } from "./form-field";
import { SectionCard } from "./section-card";

type Panel = "google" | "devices" | "delete";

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

function isEmailLimitReached(result: unknown): boolean {
  const { error } = (result ?? {}) as { error?: { code?: string } | null };
  return error?.code === customerEmailLimitCode;
}

export function AccountSettingsControls({
  enabled,
  googleAvailable,
  googleConnected,
  linkError,
  linkedNotice,
}: Readonly<{
  enabled: boolean;
  googleAvailable: boolean;
  googleConnected: boolean;
  linkError: string | null;
  linkedNotice: string | null;
}>) {
  const session = customerAuthClient.useSession();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<Readonly<{ panel: Panel; text: string; failed: boolean }> | null>(null);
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
  if (!enabled) return <p className="text-sm text-muted-foreground">Accounts are not open yet.</p>;

  async function run(panel: Panel, action: () => Promise<unknown>, success: string | null) {
    setPending(true);
    setMessage(null);
    try {
      const result = await action();
      if (isEmailLimitReached(result)) {
        setMessage({ panel, text: "We cannot send this email today. Please try again tomorrow.", failed: true });
        return;
      }
      assertCustomerAuthActionSucceeded(result);
      if (success) setMessage({ panel, text: success, failed: false });
    } catch (error: unknown) {
      reportStorefrontHandledError(error, "customer.account_action");
      setMessage({ panel, text: "That did not work. Please try again.", failed: true });
    } finally {
      setPending(false);
    }
  }

  /** The result, beside the button that asked for it. */
  const outcome = (panel: Panel) => {
    const shown = message?.panel === panel ? message : null;
    return (
      <>
        <FormStatus>{shown && !shown.failed ? shown.text : null}</FormStatus>
        <FormError>{shown?.failed ? shown.text : null}</FormError>
      </>
    );
  };

  const connectGoogle = () =>
    run(
      "google",
      () =>
        customerAuthClient.linkSocial({
          provider: "google",
          callbackURL: customerGoogleLinkedCallbackURL,
          errorCallbackURL: customerGoogleLinkErrorCallbackURL,
        }),
      null,
    );

  const signOut = () =>
    run("devices", async () => {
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
        <SectionCard title="Google">
          <div className="grid gap-4">
            {googleConnected ? (
              <p className="text-sm leading-6 text-muted-foreground">Connected.</p>
            ) : (
              <>
                <p className="text-sm leading-6 text-muted-foreground">Use the Google account with the same email.</p>
                <Button type="button" variant="outline" className="justify-self-start" disabled={pending} focusableWhenDisabled={pending} onClick={connectGoogle}>Connect Google</Button>
              </>
            )}
            {outcome("google")}
            <FormError>{linkError}</FormError>
            <FormStatus>{linkedNotice}</FormStatus>
          </div>
        </SectionCard>
      ) : null}
      <SectionCard title="Sign out">
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" disabled={pending} focusableWhenDisabled={pending} onClick={signOut}>Sign out</Button>
            <Button type="button" variant="outline" disabled={pending} focusableWhenDisabled={pending} onClick={() => run("devices", () => customerAuthClient.revokeOtherSessions(), "Your other devices are signed out.")}>Sign out other devices</Button>
          </div>
          {outcome("devices")}
        </div>
      </SectionCard>
      <SectionCard title="Delete account">
        <div className="grid gap-4">
          <p className="text-sm leading-6 text-muted-foreground">We email you a link to confirm.</p>
          <Button type="button" variant="destructive" className="justify-self-start" disabled={pending} focusableWhenDisabled={pending} onClick={() => run("delete", () => customerAuthClient.deleteUser(), "Check your email for a link to confirm. It works once, for one hour.")}>Delete account</Button>
          {outcome("delete")}
        </div>
      </SectionCard>
    </div>
  );
}
