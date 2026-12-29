import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import {
  account,
  and,
  db,
  eq,
  like,
  opsAuditEvents,
  or,
  session,
  user,
  verification,
} from "@perfume-aura/db";
import { OWNER_ROLE } from "./auth-policy";
import { safeAuditMetadata } from "./ops-audit";
import {
  findCredentialAccountsForUpdate,
  findExistingOwnerForUpdate,
  findUserByEmailForUpdate,
  lockOwnerIdentity,
  type OwnerTransaction,
} from "./owner-maintenance";
import {
  OWNER_SETUP_CODE_LENGTH,
  OWNER_SETUP_CODE_MINUTES,
  OWNER_SETUP_CODE_TRIES,
  OWNER_SETUP_CODES_PER_DAY,
  OWNER_SETUP_RESEND_SECONDS,
} from "./owner-setup-policy";

const DAY = 24 * 60 * 60 * 1_000;
const codeRow = (email: string) => `owner-setup-code:${email}`;
const allowanceRow = (email: string) => `owner-setup-allowance:${email}`;

export type OwnerSetupResult =
  | "completed"
  | "closed"
  | "invalid-code"
  | "code-expired";

/** Six digits are guessable from a plain hash, so the server secret is part of it. */
function codeDigest(email: string, code: string, secret: string): string {
  return createHmac("sha256", secret).update(`owner-setup:${email}:${code}`).digest("hex");
}

function isSameDigest(left: string, right: string): boolean {
  const [a, b] = [Buffer.from(left), Buffer.from(right)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Setup is over once the address is the owner's. It also refuses an address that
 * another account uses, and an owner with sign-in codes on their phone: a
 * mailbox alone must not get around that second step.
 */
async function openSetup(transaction: OwnerTransaction, email: string) {
  await lockOwnerIdentity(transaction);
  const owner = await findExistingOwnerForUpdate(transaction);
  const taken = await findUserByEmailForUpdate(transaction, email);
  return taken || owner?.twoFactorEnabled ? null : { owner };
}

/** What the page shows. It takes no locks, because anyone may open the page. */
export async function isOwnerSetupOpen(email: string): Promise<boolean> {
  const blocking = await db
    .select({ id: user.id })
    .from(user)
    .where(or(eq(user.email, email), and(eq(user.role, OWNER_ROLE), eq(user.twoFactorEnabled, true))))
    .limit(1);
  return blocking.length === 0;
}

async function readRow(transaction: OwnerTransaction, identifier: string) {
  const [row] = await transaction
    .select()
    .from(verification)
    .where(eq(verification.identifier, identifier))
    .limit(1);
  return row ?? null;
}

async function replaceRow(
  transaction: OwnerTransaction,
  identifier: string,
  value: string,
  expiresAt: Date,
) {
  await transaction.delete(verification).where(eq(verification.identifier, identifier));
  await transaction.insert(verification).values({ id: randomUUID(), identifier, value, expiresAt });
}

/** A new code to email, or null when none may be sent. It replaces the old one. */
export async function issueOwnerSetupCode(
  email: string,
  secret: string,
): Promise<string | null> {
  return db.transaction(async (transaction) => {
    if (!(await openSetup(transaction, email))) return null;

    const now = Date.now();
    const current = await readRow(transaction, codeRow(email));
    if (current && now - current.createdAt.getTime() < OWNER_SETUP_RESEND_SECONDS * 1_000) return null;

    const allowance = await readRow(transaction, allowanceRow(email));
    const isSameDay = allowance !== null && allowance.expiresAt.getTime() > now;
    const sent = isSameDay ? Number(allowance.value) : 0;
    if (sent >= OWNER_SETUP_CODES_PER_DAY) return null;
    await replaceRow(
      transaction,
      allowanceRow(email),
      String(sent + 1),
      isSameDay ? allowance.expiresAt : new Date(now + DAY),
    );

    const code = String(randomInt(10 ** OWNER_SETUP_CODE_LENGTH)).padStart(OWNER_SETUP_CODE_LENGTH, "0");
    await replaceRow(
      transaction,
      codeRow(email),
      `${codeDigest(email, code, secret)}:0`,
      new Date(now + OWNER_SETUP_CODE_MINUTES * 60_000),
    );
    return code;
  });
}

/**
 * Checks the code and opens the owner account in one transaction. The password
 * arrives with the code and is not kept before it, so nobody can leave a
 * password waiting for the real owner to confirm. With an owner already there,
 * that one account moves to the new email and password: its history stays, and
 * every old session and reset link stops working.
 */
export async function completeOwnerSetup(input: {
  email: string;
  code: string;
  password: string;
  secret: string;
}): Promise<OwnerSetupResult> {
  const { email, code, password, secret } = input;
  const passwordHash = await hashPassword(password);

  return db.transaction(async (transaction) => {
    const setup = await openSetup(transaction, email);
    if (!setup) return "closed";

    const row = await readRow(transaction, codeRow(email));
    const [digest = "", tries = "0"] = row?.value.split(":") ?? [];
    if (!row || row.expiresAt.getTime() <= Date.now() || Number(tries) >= OWNER_SETUP_CODE_TRIES) {
      return "code-expired";
    }
    if (!isSameDigest(digest, codeDigest(email, code, secret))) {
      const used = Number(tries) + 1;
      // Returned, not thrown: a rollback would give the try back.
      await transaction
        .update(verification)
        .set({ value: `${digest}:${used}` })
        .where(eq(verification.id, row.id));
      return used >= OWNER_SETUP_CODE_TRIES ? "code-expired" : "invalid-code";
    }

    await transaction.delete(verification).where(eq(verification.identifier, codeRow(email)));
    await transaction.delete(verification).where(eq(verification.identifier, allowanceRow(email)));

    const ownerId = setup.owner?.id ?? randomUUID();
    let sessionsRevoked = 0;
    if (setup.owner) {
      await transaction
        .update(user)
        .set({ email, emailVerified: true, updatedAt: new Date() })
        .where(eq(user.id, ownerId));
      const revoked = await transaction
        .delete(session)
        .where(eq(session.userId, ownerId))
        .returning({ id: session.id });
      sessionsRevoked = revoked.length;
      await transaction
        .delete(verification)
        .where(and(eq(verification.value, ownerId), like(verification.identifier, "reset-password:%")));
    } else {
      await transaction
        .insert(user)
        .values({ id: ownerId, name: "Owner", email, emailVerified: true, role: OWNER_ROLE });
    }

    const credential = await findCredentialAccountsForUpdate(transaction, ownerId);
    if (credential) {
      await transaction
        .update(account)
        .set({ password: passwordHash, updatedAt: new Date() })
        .where(eq(account.id, credential.id));
    } else {
      await transaction.insert(account).values({
        id: randomUUID(),
        accountId: ownerId,
        issuer: "local:credential",
        providerId: "credential",
        userId: ownerId,
        password: passwordHash,
      });
    }

    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId: ownerId,
      action: setup.owner ? "owner.setup.moved" : "owner.setup.created",
      targetType: "user",
      targetId: ownerId,
      metadata: safeAuditMetadata({ sessions_revoked: sessionsRevoked }),
    });
    return "completed";
  });
}
