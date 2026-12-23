import { notFound } from "next/navigation";
import { DbUnavailableState } from "@/components/db-empty-state";
import { getInvoice } from "@/lib/invoices";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { formatBusinessDate } from "@/lib/business-date";
import { requireRouteId } from "@/lib/route-id";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";

export const dynamic = "force-dynamic";
export const metadata = { title: "Print invoice" };

/**
 * Invoice paper for the browser's own Print and Save as PDF. It sits outside the
 * dashboard shell, so the menu never prints, and stays black on white in the dark
 * theme (Astryx colours paragraphs and headings itself).
 */
export default async function InvoicePrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireCapability("invoices.print", { redirectToLogin: true });
  const id = requireRouteId((await params).id);
  const result = await safeDbQuery(() => getInvoice(id));
  if (result.error) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <DbUnavailableState message={result.error} />
      </main>
    );
  }
  if (!result.data) notFound();
  const inv = result.data;
  const hasReturnedLines = inv.lines.some(
    (line) => line.quantityReturned > 0,
  );

  return (
    <div className="min-h-svh bg-white text-black [--color-text-primary:black] [color-scheme:light]">
      {/* Only this page has the rule, so a dark theme never fills the paper around it. */}
      <style>{`@media print { html, body { background: white !important; } }`}</style>
      <main className="mx-auto max-w-3xl p-4 sm:p-8 print:p-0">
        <div className="mb-8 flex items-start justify-between">
          <div>
            <p className="text-lg font-semibold">Perfume Aura</p>
            <p className="text-sm text-neutral-600">perfumeaura.com</p>
          </div>
          <div className="text-right">
            <h1 className="text-xl font-semibold">{inv.number ?? "Draft invoice"}</h1>
            <p className="text-sm uppercase tracking-wide">{statusWord("invoice", inv.status).label}</p>
            {inv.issueDate ? (
              <p className="text-sm text-neutral-600">
                Issued {formatBusinessDate(inv.issueDate)}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mb-8">
          <p className="text-xs font-medium uppercase text-neutral-500">Bill to</p>
          <p className="font-medium">{inv.customerName}</p>
          {inv.customerEmail ? (
            <p className="text-sm">{inv.customerEmail}</p>
          ) : null}
          {inv.customerPhone ? (
            <p className="text-sm">{inv.customerPhone}</p>
          ) : null}
        </div>

        <table className="mb-8 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-300 text-left">
              <th className="py-2 pr-2">Description</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              {hasReturnedLines ? (
                <th className="py-2 pr-2 text-right">Returned</th>
              ) : null}
              <th className="py-2 pr-2 text-right">Unit</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((line) => (
              <tr key={line.id} className="border-b border-neutral-100">
                <td className="py-2 pr-2">{line.description}</td>
                <td className="py-2 pr-2 text-right tabular-nums">
                  {formatQty(line.quantity)}
                </td>
                {hasReturnedLines ? (
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {formatQty(line.quantityReturned)}
                  </td>
                ) : null}
                <td className="py-2 pr-2 text-right tabular-nums">
                  {formatInr(line.unitPriceCents)}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {formatInr(line.lineTotalCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="ml-auto flex w-48 flex-col gap-1 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatInr(inv.subtotalCents)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Total (INR)</span>
            <span className="tabular-nums">{formatInr(inv.totalCents)}</span>
          </div>
          <div className="flex justify-between">
            <span>Paid</span>
            <span className="tabular-nums">{formatInr(inv.amountPaidCents)}</span>
          </div>
          <div className="flex justify-between border-t border-neutral-300 pt-1 font-semibold">
            <span>Balance</span>
            <span className="tabular-nums">{formatInr(inv.balanceCents)}</span>
          </div>
        </div>

        {inv.notes ? (
          <p className="mt-8 text-sm text-neutral-600 whitespace-pre-wrap">
            {inv.notes}
          </p>
        ) : null}

        {hasReturnedLines ? (
          <p className="mt-4 text-sm text-neutral-600">
            Returned bottles are back in stock. Any refund is handled
            separately.
          </p>
        ) : null}

        <p className="mt-12 text-center text-xs text-neutral-600 print:hidden">
          To keep a copy, choose Print in your browser, then Save as PDF.
        </p>
      </main>
    </div>
  );
}
