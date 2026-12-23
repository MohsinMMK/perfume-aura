import { AsyncLocalStorage } from "node:async_hooks";

type Delivery = { sent: Promise<void> | null };

const inviteDelivery = new AsyncLocalStorage<Delivery>();

/**
 * Sends a set-up link and waits for the mail server's answer. Better Auth sends
 * reset mail in the background and swallows its failures, which is right for
 * the public form and wrong for an owner who must know if an invite went out.
 */
export async function deliverStaffInvite(
  requestLink: () => Promise<unknown>,
): Promise<void> {
  const delivery: Delivery = { sent: null };
  await inviteDelivery.run(delivery, requestLink);
  if (!delivery.sent) throw new Error("No invite email was started");
  await delivery.sent;
}

/** Runs one reset delivery, telling it whether a staff invite asked for it. */
export async function trackResetDelivery(
  deliver: (isInvite: boolean) => Promise<void>,
): Promise<void> {
  const delivery = inviteDelivery.getStore();
  const sent = deliver(delivery !== undefined);
  if (delivery) delivery.sent = sent;
  await sent;
}
