import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { TwoFactorEnrollmentForm } from "@/components/auth/two-factor-enrollment-form";
import { PageHeader } from "@/components/page-header";
import { isOpsTwoFactorRequired } from "@/lib/ops-security-policy";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Security",
  description: "Your password and sign-in protection",
};

export default async function SecuritySettingsPage() {
  const session = await requireCapability("security.self", {
    redirectToLogin: true,
    allowPendingTwoFactor: true,
  });
  const twoFactorRequired = isOpsTwoFactorRequired();
  const hasTwoFactor = session.user.twoFactorEnabled === true;

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Security"
        description="Your password and sign-in protection."
      />

      {!twoFactorRequired || hasTwoFactor ? (
        <SectionCard
          title="Password"
          description="If you forget it, ask for a link on the sign-in page. A link works once, for 30 minutes."
          padded
        >
          <ChangePasswordForm />
        </SectionCard>
      ) : null}

      <SectionCard
        title="Authenticator app"
        description={
          hasTwoFactor
            ? "You need a code from your phone each time you sign in."
            : twoFactorRequired
              ? "Set this up first. The rest of the app opens after that."
              : "Ask for a code from your phone at sign-in, so a stolen password is not enough."
        }
        actions={hasTwoFactor ? <StatusText label="On" tone="success" /> : undefined}
        padded
      >
        {hasTwoFactor ? (
          <Text as="p" color="secondary">
            It cannot be turned off here.
          </Text>
        ) : (
          <TwoFactorEnrollmentForm enforced={twoFactorRequired} />
        )}
      </SectionCard>
    </VStack>
  );
}
