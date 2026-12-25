import { useId, type ReactNode } from "react";
import { Card, CardAction, CardContent, CardHeader } from "@perfume-aura/ui/components/card";

/** One titled block. Every account, order and cart section uses it. */
export function SectionCard({
  title,
  action,
  children,
}: Readonly<{ title: ReactNode; action?: ReactNode; children: ReactNode }>) {
  const id = useId();
  return (
    <Card role="region" aria-labelledby={id} className="gap-4 shadow-none max-sm:[--card-spacing:--spacing(4)]">
      <CardHeader className="items-center">
        <h2 id={id} className="text-lg font-semibold">{title}</h2>
        {action ? <CardAction className="row-span-1 self-center">{action}</CardAction> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
