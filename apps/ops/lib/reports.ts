"use server";

import { businessPeriodBounds } from "@perfume-aura/db";
import { readOperationsReport, type OperationsReport } from "@/lib/report-reads";
import { requireCapability } from "@/lib/session";

export type { OperationsReport } from "@/lib/report-reads";

export async function getOperationsReport(days = 30): Promise<OperationsReport> {
  await requireCapability("finance.view");
  return readOperationsReport(businessPeriodBounds(days), days);
}
