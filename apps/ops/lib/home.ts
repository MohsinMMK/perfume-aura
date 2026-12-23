import {
  readHomeToday,
  readPastDueInvoiceCount,
  type HomeToday,
} from "@/lib/home-reads";
import { hasOpsCapability } from "@/lib/ops-access";
import { requireCapability } from "@/lib/session";

export async function getHomeToday(): Promise<HomeToday> {
  const session = await requireCapability("dashboard.view");
  return readHomeToday({
    canViewMoney: hasOpsCapability(session.user.role, "finance.view"),
  });
}

export async function countPastDueInvoices(): Promise<number> {
  await requireCapability("finance.view");
  return readPastDueInvoiceCount();
}
