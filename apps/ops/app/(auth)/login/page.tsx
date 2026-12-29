import Link from "next/link";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ownerSetupEmail } from "@/lib/owner-setup-policy";
import { LoginForm } from "./login-form";

export const metadata = {
  title: "Sign in",
  description: "Owner and staff sign-in for Perfume Aura operations",
};

export default function LoginPage() {
  return (
    <main className="w-full max-w-md">
      <VStack gap={6} align="center">
        <Card padding={6} className="w-full">
          <VStack gap={6}>
            <VStack gap={2}>
              <Text type="label" color="secondary">Perfume Aura Operations</Text>
              <Heading level={1}>Sign in</Heading>
              <Text as="p" color="secondary">
                For the owner and staff. Customers sign in on the website.
              </Text>
            </VStack>
            <LoginForm />
            {ownerSetupEmail() ? (
              <Link
                href="/sign-up"
                className="inline-flex min-h-11 items-center justify-center rounded-md text-sm text-secondary underline-offset-4 hover:text-primary hover:underline"
              >
                First time? Create the owner account
              </Link>
            ) : null}
          </VStack>
        </Card>
        <Link
          href="https://perfumeaura.com"
          className="inline-flex min-h-11 items-center text-sm text-secondary underline-offset-4 hover:text-primary hover:underline"
        >
          Go to the website
        </Link>
      </VStack>
    </main>
  );
}
