import { claimInquiryRateLimit, inquiryRateLimitDigest } from "./inquiry-security";

/**
 * Codes, reset links and deletion links share the mail plan's 100 emails a day
 * with order emails and Ops, so account emails stop well before that. A window
 * starts at its first email, so two full ones can fall within one day: keep
 * twice this number under the plan.
 */
export const dailyAccountEmails = 40;
export const dailyAccountEmailsPerVisitor = 20;

const day = 24 * 60 * 60 * 1_000;

/** Takes one email from today's allowance. A visitor over their own share uses none of the rest. */
export async function claimAccountEmail(
  visitorIp: string | null,
  secret: string,
): Promise<boolean> {
  const isVisitorAllowed = await claimInquiryRateLimit({
    key: `account-email:visitor:${inquiryRateLimitDigest(visitorIp ?? "unknown", secret)}`,
    limit: dailyAccountEmailsPerVisitor,
    windowMilliseconds: day,
  });
  if (!isVisitorAllowed) return false;
  const isAllowed = await claimInquiryRateLimit({
    key: "account-email:all",
    limit: dailyAccountEmails,
    windowMilliseconds: day,
  });
  if (!isAllowed) console.error("Account emails reached today's limit");
  return isAllowed;
}
