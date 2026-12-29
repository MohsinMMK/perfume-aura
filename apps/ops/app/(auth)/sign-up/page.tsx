import { notFound } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { isOwnerSetupOpen } from "@/lib/owner-setup";
import { ownerSetupEmail } from "@/lib/owner-setup-policy";
import { SignUpForm } from "./sign-up-form";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Create the owner account",
  description: "Set up the owner account for Perfume Aura operations",
};

export default async function SignUpPage() {
  const email = ownerSetupEmail();
  if (!email) notFound();
  const isOpen = await isOwnerSetupOpen(email);

  return (
    <main className="w-full max-w-md">
      <Card padding={6}>
        <VStack gap={6}>
          <VStack gap={2}>
            <Text type="label" color="secondary">Perfume Aura Operations</Text>
            <Heading level={1}>Create the owner account</Heading>
            <Text as="p" color="secondary">
              {isOpen
                ? "Only the owner's email works here. Staff join by invitation."
                : "The owner account is ready. Sign in with its email and password."}
            </Text>
          </VStack>
          {isOpen ? (
            <SignUpForm />
          ) : (
            <Button label="Sign in" href="/login" variant="primary" width="100%" />
          )}
        </VStack>
      </Card>
    </main>
  );
}
