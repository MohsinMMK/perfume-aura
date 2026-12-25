import type { ReactNode } from "react";
import { Card, CardContent } from "@perfume-aura/ui/components/card";
import { pageTitleClass } from "./link-styles";

export function AccountAuthShell({
  title,
  description,
  children,
  footer,
}: Readonly<{
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
}>) {
  return (
    <div className="mx-auto w-full max-w-md">
      <h1 className={pageTitleClass}>{title}</h1>
      <p className="mt-3 leading-7 text-muted-foreground">{description}</p>
      <Card className="mt-6 shadow-none max-sm:[--card-spacing:--spacing(4)]">
        <CardContent>{children}</CardContent>
      </Card>
      {footer ? <div className="mt-5 text-sm leading-6 text-muted-foreground">{footer}</div> : null}
    </div>
  );
}
