import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { formatBusinessDate } from "@/lib/business-date";
import { REPORT_PERIODS, type ReportPeriod } from "@/lib/report-period";

type PeriodTabsProps = {
  pathname: "/reports" | "/finance";
  days: ReportPeriod;
  /** First and last day shown, once the page has its data. */
  range?: { from: Date | string; to: Date | string };
};

export function PeriodTabs({ pathname, days, range }: PeriodTabsProps) {
  return (
    <VStack gap={2}>
      <FilterTabs
        label="Period"
        value={String(days)}
        tabs={REPORT_PERIODS.map((period) => ({
          value: String(period),
          label: period === 1 ? "Today" : `${period} days`,
          href: `${pathname}?days=${period}`,
        }))}
      />
      {range ? (
        <Text size="sm" color="secondary">
          {days === 1
            ? formatBusinessDate(range.to)
            : `${formatBusinessDate(range.from)} to ${formatBusinessDate(range.to)}, today included`}
        </Text>
      ) : null}
    </VStack>
  );
}
