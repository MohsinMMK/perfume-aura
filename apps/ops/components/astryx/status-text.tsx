import { HStack } from "@astryxdesign/core/HStack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import type { StatusTone, StatusWord } from "@/lib/status-words";

/**
 * A coloured dot with its words. The dot is decoration: the words carry the
 * meaning. Take `status` from `statusWord()`, or pass a label and tone.
 */
export function StatusText(
  props: { status: StatusWord } | { label: string; tone: StatusTone },
) {
  const { label, tone } = "status" in props ? props.status : props;
  return (
    <HStack gap={2} align="center" className="whitespace-nowrap">
      <span aria-hidden="true" className="inline-flex">
        <StatusDot variant={tone} label={label} />
      </span>
      <Text>{label}</Text>
    </HStack>
  );
}
