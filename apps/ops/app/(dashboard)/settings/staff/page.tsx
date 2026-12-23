import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { DeactivateStaffButton } from "@/components/auth/deactivate-staff-button";
import { StaffInviteForm } from "@/components/auth/staff-invite-form";
import { PageHeader } from "@/components/page-header";
import { areOpsStaffInvitesEnabled } from "@/lib/ops-security-policy";
import { requireCapability } from "@/lib/session";
import { listStaffAccounts } from "@/lib/staff-operations";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Staff access",
  description: "Invite staff and remove access",
};

export default async function StaffAccessPage() {
  await requireCapability("security.staff.manage", { redirectToLogin: true });
  const [staffAccounts, invitesEnabled] = await Promise.all([
    listStaffAccounts(),
    areOpsStaffInvitesEnabled(),
  ]);

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Staff access" description="Invite staff and remove access." />

      <SectionCard
        title="Invite staff"
        description={
          invitesEnabled
            ? "They get an email with a link to choose their own password."
            : "Invites are off until outgoing email is set up."
        }
        padded
      >
        <StaffInviteForm enabled={invitesEnabled} />
      </SectionCard>

      <SectionCard
        title="Staff"
        description="Removing access signs the person out. What they did stays in your records."
      >
        {staffAccounts.length === 0 ? (
          <EmptyState title="No staff yet" description="People you invite show here." />
        ) : (
          <List hasDividers>
            {staffAccounts.map((staff) => (
              <ListItem
                key={staff.id}
                label={<Text weight="semibold">{staff.name}</Text>}
                description={
                  <VStack gap={1} align="start">
                    <Text color="secondary" className="break-all">
                      {staff.email}
                    </Text>
                    {staff.banned ? (
                      <StatusText label="No access" tone="neutral" />
                    ) : staff.emailVerified ? (
                      <StatusText label="Active" tone="success" />
                    ) : (
                      <StatusText label="Has not set a password yet" tone="warning" />
                    )}
                  </VStack>
                }
                endContent={
                  staff.banned ? undefined : <DeactivateStaffButton staffUserId={staff.id} />
                }
              />
            ))}
          </List>
        )}
      </SectionCard>
    </VStack>
  );
}
