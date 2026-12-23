/** The periods Reports and Profit offer; both read `?days=` through here. */
export const REPORT_PERIODS = [1, 7, 30, 90] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export function parseReportPeriod(value: string | undefined): ReportPeriod {
  return REPORT_PERIODS.find((days) => String(days) === value) ?? 30;
}
