"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { Step, Stepper } from "@astryxdesign/core/Stepper";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { PhoneMatch, type PhoneMatchOption } from "@/components/customers/phone-match";
import { FormField, TextAreaField } from "@/components/form-field";
import { InvoiceShareActions } from "@/components/invoices/invoice-share-actions";
import { listCustomersWithPhone } from "@/lib/customers";
import { createInvoiceWhatsAppUrl } from "@/lib/invoice-sharing";
import { formatInr, formatQty } from "@/lib/money";
import { completeSaleAction } from "@/lib/sales";
import type { SaleCatalogItem } from "@/lib/sales";
import { saleAvailability } from "@/lib/sale-words";
import { PAYMENT_METHOD_WORDS } from "@/lib/status-words";

type CustomerOption = { id: string; name: string; phone: string | null };

type DraftLine = {
  variantId: string;
  quantity: number;
};

type SavedSale = {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  totalCents: number;
  amountPaidCents: number;
  alreadySaved: boolean;
  whatsappUrl: string | null;
};

type SaleWizardProps = {
  customers: CustomerOption[];
  catalog: SaleCatalogItem[];
  canRecordPayment: boolean;
  /** Series recipes and prices are the owner's to change. */
  canEditSeries: boolean;
  /** Chosen already when the sale starts from a customer's page. */
  initialCustomerId?: string;
};

const steps = ["Customer", "Perfumes", "Check and save"] as const;

/** Each sale gets a fresh form, so its save keys are never used twice. */
export function SaleWizard(props: SaleWizardProps) {
  const [saleNumber, setSaleNumber] = useState(1);
  return (
    <SaleForm
      key={saleNumber}
      {...props}
      initialCustomerId={saleNumber === 1 ? props.initialCustomerId : undefined}
      onNewSale={() => setSaleNumber((current) => current + 1)}
    />
  );
}

/** What was sold, and the three things people do next. */
function SaleSaved({ sale, onNewSale }: { sale: SavedSale; onNewSale: () => void }) {
  const left = sale.totalCents - sale.amountPaidCents;
  return (
    <Card>
      <VStack gap={5}>
        <Banner
          status={sale.alreadySaved ? "warning" : "success"}
          role="status"
          title={
            sale.alreadySaved
              ? "This sale was already saved, so it was not saved again"
              : "Sale saved"
          }
          description={
            sale.alreadySaved
              ? "Open the invoice and check that the bottles on it are right."
              : "The bottles are handed over and taken off your stock."
          }
        />
        <VStack gap={1}>
          <Text color="secondary">
            {sale.invoiceNumber} · {sale.customerName}
          </Text>
          <Text size="2xl" weight="semibold" hasTabularNumbers>
            {formatInr(sale.totalCents)}
          </Text>
          <Text color="secondary" hasTabularNumbers>
            {left > 0 ? `${formatInr(left)} left to pay` : "Paid in full"}
          </Text>
        </VStack>
        <HStack gap={2} wrap="wrap">
          <Button type="button" label="New sale" variant="primary" onClick={onNewSale} />
          <Button
            label="Open invoice"
            href={`/invoices/${sale.invoiceId}`}
            variant="secondary"
          />
        </HStack>
        <InvoiceShareActions invoiceId={sale.invoiceId} whatsappUrl={sale.whatsappUrl} />
      </VStack>
    </Card>
  );
}

function SaleForm({
  customers: savedCustomers,
  catalog,
  canRecordPayment,
  canEditSeries,
  initialCustomerId,
  onNewSale,
}: SaleWizardProps & { onNewSale: () => void }) {
  const router = useRouter();
  // Stock is often added in another tab, so read it again on coming back.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [router]);
  const [step, setStep] = useState(0);
  const [saved, setSaved] = useState<SavedSale | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  // Someone saved after this page opened, found by phone number.
  const [foundCustomer, setFoundCustomer] = useState<CustomerOption | null>(null);
  const customers =
    foundCustomer && !savedCustomers.some((option) => option.id === foundCustomer.id)
      ? [...savedCustomers, foundCustomer]
      : savedCustomers;
  const [phoneMatches, setPhoneMatches] = useState<PhoneMatchOption[]>([]);
  const [allowSharedPhone, setAllowSharedPhone] = useState(false);
  const [customerMode, setCustomerMode] = useState<"existing" | "new">(
    customers.length > 0 ? "existing" : "new",
  );
  const [customerId, setCustomerId] = useState(
    customers.some((option) => option.id === initialCustomerId) ? (initialCustomerId ?? "") : "",
  );
  const [newCustomer, setNewCustomer] = useState({
    name: "",
    email: "",
    phone: "",
    addressLine: "",
    city: "",
    notes: "",
  });
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [productId, setProductId] = useState("");
  const [recordPayment, setRecordPayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "bank_transfer" | "card" | "other"
  >("cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const paymentKeyRef = useRef(crypto.randomUUID());

  const { catalogById, productOptions } = useMemo(() => {
    const names = new Map(catalog.map((item) => [item.productId, item.productName]));
    return {
      catalogById: new Map(catalog.map((item) => [item.variantId, item])),
      productOptions: [...names].map(([value, label]) => ({ value, label })),
    };
  }, [catalog]);
  const sizes = catalog.filter((item) => item.productId === productId);

  const preview = useMemo(() => {
    const resolved = lines.flatMap((line) => {
      const item = catalogById.get(line.variantId);
      if (!item) return [];
      // Finished bottles go first; the server makes the rest from the recipe.
      const fromStock = Math.min(line.quantity, Math.max(0, item.finishedAvailable));
      const toMake = line.quantity - fromStock;
      const { quantity: available } = saleAvailability(item);
      return [
        {
          ...item,
          quantity: line.quantity,
          toMake,
          oilMl:
            toMake > 0 && item.concentrationPercent !== null
              ? Math.ceil((item.sizeMl * toMake * item.concentrationPercent) / 100)
              : 0,
          available,
        },
      ];
    });
    // Sizes of one perfume share its oil, so two lines that fit alone may not fit together.
    const oil = new Map<string, { productName: string; neededMl: number; freeMl: number }>();
    for (const line of resolved) {
      oil.set(line.productId, {
        productName: line.productName,
        neededMl: (oil.get(line.productId)?.neededMl ?? 0) + line.oilMl,
        freeMl: line.availableOilMl,
      });
    }
    return {
      lines: resolved,
      oilShort: [...oil.values()].filter((row) => row.neededMl > Math.max(0, row.freeMl)),
      oilMl: resolved.reduce((total, line) => total + line.oilMl, 0),
      madeBottles: resolved.reduce((total, line) => total + line.toMake, 0),
      bottles: resolved.reduce((total, line) => total + line.quantity, 0),
      totalCents: resolved.reduce(
        (total, line) => total + line.retailCents * line.quantity,
        0,
      ),
    };
  }, [catalogById, lines]);
  const isShort =
    preview.oilShort.length > 0 ||
    preview.lines.some((line) => line.quantity > line.available);

  function setQuantity(variantId: string, quantity: number) {
    setLines((current) =>
      current.some((line) => line.variantId === variantId)
        ? current.map((line) =>
            line.variantId === variantId ? { ...line, quantity } : line,
          )
        : [...current, { variantId, quantity }],
    );
  }

  function removeLine(variantId: string) {
    setLines((current) => current.filter((line) => line.variantId !== variantId));
  }

  const customer = customers.find((option) => option.id === customerId);
  const customerName =
    customerMode === "existing" ? (customer?.name ?? "") : newCustomer.name.trim();
  const customerPhone =
    customerMode === "existing" ? (customer?.phone ?? "") : newCustomer.phone;

  /** Asks about a known number now, not after the whole sale is typed. */
  async function leaveCustomerStep() {
    if (pending) return;
    if (customerMode === "new" && newCustomer.phone.trim() && !allowSharedPhone) {
      setPending(true);
      try {
        const matches = await listCustomersWithPhone(newCustomer.phone);
        setPhoneMatches(matches);
        if (matches.length > 0) return;
      } catch {
        // Saving the sale checks the number again.
      } finally {
        setPending(false);
      }
    }
    setStep(1);
  }

  async function saveSale() {
    if (pending) return;
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await completeSaleAction({
        idempotencyKey: idempotencyKeyRef.current,
        customerId: customerMode === "existing" ? customerId : "",
        name: newCustomer.name,
        email: newCustomer.email,
        phone: newCustomer.phone,
        addressLine: newCustomer.addressLine,
        city: newCustomer.city,
        customerNotes: newCustomer.notes,
        allowSharedPhone,
        lines: preview.lines.map((line) => ({
          variantId: line.variantId,
          quantity: line.quantity,
        })),
        paymentAmount:
          canRecordPayment && recordPayment ? preview.totalCents / 100 : undefined,
        paymentMethod,
        paymentReference,
        paymentNote,
        paymentIdempotencyKey: paymentKeyRef.current,
        paidAt: new Date().toISOString(),
      });
      if (!result.ok) {
        if (result.phoneMatches) {
          setPhoneMatches(result.phoneMatches);
          setStep(0);
          setPending(false);
          return;
        }
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        if (["customerId", "name", "email", "phone", "city", "addressLine", "customerNotes"].some(
          (field) => result.fieldErrors?.[field],
        )) {
          setStep(0);
        }
        setPending(false);
        return;
      }
      const sale = result.data!;
      setSaved({
        ...sale,
        customerName,
        whatsappUrl: sale.alreadySaved
          ? null
          : createInvoiceWhatsAppUrl({
              invoiceNumber: sale.invoiceNumber,
              customerName,
              customerPhone,
              total: formatInr(sale.totalCents),
              balance: formatInr(sale.totalCents - sale.amountPaidCents),
              items: preview.lines.map(
                (line) => `${line.productName} · ${line.sizeMl} ml × ${formatQty(line.quantity)}`,
              ),
            }),
      });
      // The next sale starts from the stock this one left.
      router.refresh();
    } catch {
      setError("We could not tell if the sale was saved. Press Save sale again; it will not be saved twice.");
      setPending(false);
    }
  }

  const canNext =
    step === 0
      ? customerMode === "existing"
        ? Boolean(customerId)
        : newCustomer.name.trim().length > 0 && phoneMatches.length === 0
      : step === 1
        ? preview.lines.length > 0 && !isShort
        : true;

  const customerIdError = fieldErrors.customerId?.[0];

  if (saved) return <SaleSaved sale={saved} onNewSale={onNewSale} />;

  return (
    <Card>
      <VStack gap={6}>
        <VStack gap={2}>
          <Heading level={1}>New sale</Heading>
          <Text color="secondary">
            Ready bottles are used first. The rest are made when you save.
          </Text>
          <Stepper
            label="Sale steps"
            activeStep={step}
            density="compact"
            // Finished steps can be revisited; later ones open through Next.
            onStepClick={(index) => {
              if (index < step) setStep(index);
            }}
            horizontalOptions={{
              minimumStepWidth: 140,
              collapsedVariant: "withLabel",
            }}
          >
            {steps.map((label, index) => (
              <Step key={label} step={index} label={label} isDisabled={index > step} />
            ))}
          </Stepper>
        </VStack>

        {step === 0 ? (
          <VStack gap={4}>
            <Selector
              label="Who is buying?"
              width="100%"
              value={customerMode}
              onChange={(value) =>
                setCustomerMode(value === "new" ? "new" : "existing")
              }
              options={[
                {
                  value: "existing",
                  label: "Saved customer",
                  disabled: customers.length === 0,
                },
                { value: "new", label: "New customer" },
              ]}
            />
            {customerMode === "existing" ? (
              <Selector
                label="Customer"
                width="100%"
                hasSearch
                searchPlaceholder="Name or phone"
                placeholder="Choose a customer"
                presentation="adaptive"
                value={customerId}
                onChange={setCustomerId}
                options={customers.map((option) => ({
                  value: option.id,
                  label: option.phone ? `${option.name} · ${option.phone}` : option.name,
                }))}
                status={
                  customerIdError
                    ? { type: "error", message: customerIdError }
                    : undefined
                }
              />
            ) : (
              <Grid columns={{ minWidth: 200, max: 2 }} gap={4}>
                <FormField
                  label="Name"
                  name="name"
                  required
                  value={newCustomer.name}
                  onChange={(value) =>
                    setNewCustomer((current) => ({ ...current, name: value }))
                  }
                  error={fieldErrors.name?.[0]}
                  inputClassName="min-h-11"
                />
                <FormField
                  label="Email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={newCustomer.email}
                  onChange={(value) =>
                    setNewCustomer((current) => ({ ...current, email: value }))
                  }
                  error={fieldErrors.email?.[0]}
                  inputClassName="min-h-11"
                />
                <FormField
                  label="Phone"
                  name="phone"
                  autoComplete="tel"
                  value={newCustomer.phone}
                  onChange={(value) => {
                    setNewCustomer((current) => ({ ...current, phone: value }));
                    setPhoneMatches([]);
                    setAllowSharedPhone(false);
                  }}
                  error={fieldErrors.phone?.[0]}
                  inputClassName="min-h-11"
                />
                <FormField
                  label="City"
                  name="city"
                  value={newCustomer.city}
                  onChange={(value) =>
                    setNewCustomer((current) => ({ ...current, city: value }))
                  }
                  error={fieldErrors.city?.[0]}
                  inputClassName="min-h-11"
                />
                <FormField
                  label="Address"
                  name="addressLine"
                  autoComplete="street-address"
                  className="col-span-full"
                  value={newCustomer.addressLine}
                  onChange={(value) =>
                    setNewCustomer((current) => ({ ...current, addressLine: value }))
                  }
                  error={fieldErrors.addressLine?.[0]}
                  inputClassName="min-h-11"
                />
                <TextAreaField
                  label="Customer note"
                  name="customerNotes"
                  className="col-span-full"
                  value={newCustomer.notes}
                  onChange={(value) =>
                    setNewCustomer((current) => ({ ...current, notes: value }))
                  }
                  error={fieldErrors.customerNotes?.[0]}
                />
              </Grid>
            )}
            {customerMode === "new" && phoneMatches.length > 0 ? (
              <PhoneMatch
                matches={phoneMatches}
                onUse={(match) => {
                  setFoundCustomer(match);
                  setCustomerId(match.id);
                  setCustomerMode("existing");
                  setPhoneMatches([]);
                  setStep(1);
                }}
                onSeparate={() => {
                  setAllowSharedPhone(true);
                  setPhoneMatches([]);
                  setStep(1);
                }}
              />
            ) : null}
          </VStack>
        ) : null}

        {step === 1 ? (
          <VStack gap={5}>
            <VStack gap={3}>
              <Selector
                label="Perfume"
                width="100%"
                hasSearch
                searchPlaceholder="Perfume name"
                placeholder="Choose a perfume"
                presentation="adaptive"
                value={productId}
                onChange={setProductId}
                options={productOptions}
                emptyText="No perfumes with a size to sell"
              />
              {sizes.length > 0 ? (
                <List hasDividers header="Sizes">
                  {sizes.map((item) => {
                    const { quantity, words, fix } = saleAvailability(item, { canEditSeries });
                    const inSale =
                      lines.find((line) => line.variantId === item.variantId)?.quantity ?? 0;
                    return (
                      <ListItem
                        key={item.variantId}
                        label={
                          <Text weight="semibold" hasTabularNumbers>
                            {item.sizeMl} ml ·{" "}
                            {item.retailCents > 0 ? formatInr(item.retailCents) : "No price set"}
                          </Text>
                        }
                        description={
                          <Text color="secondary">
                            {words}
                            {fix ? (
                              <>
                                {". "}
                                {/* A new tab keeps the sale that is being typed. */}
                                <Link
                                  href={fix.href}
                                  target="_blank"
                                  className="text-primary underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                                >
                                  {fix.label}
                                </Link>
                              </>
                            ) : null}
                          </Text>
                        }
                        endContent={
                          // A size without a price cannot be sold, so it has no button.
                          quantity > 0 && item.retailCents > 0 ? (
                            <Button
                              type="button"
                              label={inSale > 0 ? "Add one more" : "Add"}
                              aria-label={`Add ${item.productName} ${item.sizeMl} ml`}
                              variant="secondary"
                              className="min-h-11"
                              isDisabled={inSale >= quantity}
                              onClick={() => setQuantity(item.variantId, inSale + 1)}
                            />
                          ) : undefined
                        }
                      />
                    );
                  })}
                </List>
              ) : null}
            </VStack>
            {preview.lines.length === 0 ? (
              <Text color="secondary">Choose a perfume, then add a size to the sale.</Text>
            ) : (
              <List hasDividers header="In this sale">
                {preview.lines.map((line) => (
                  <ListItem
                    key={line.variantId}
                    align="start"
                    label={
                      <Text weight="semibold">
                        {line.productName} · {line.sizeMl} ml
                      </Text>
                    }
                    description={
                      <VStack gap={2}>
                        <Text color="secondary" hasTabularNumbers>
                          {formatInr(line.retailCents)} each
                        </Text>
                        <FormField
                          label="Quantity"
                          name="quantity"
                          id={`quantity-${line.variantId}`}
                          type="number"
                          required
                          min={1}
                          step={1}
                          className="max-w-40"
                          inputClassName="min-h-11"
                          value={line.quantity}
                          onChange={(value) => {
                            const quantity = Number(value);
                            if (Number.isInteger(quantity) && quantity > 0) {
                              setQuantity(line.variantId, quantity);
                            }
                          }}
                          error={
                            line.quantity > line.available
                              ? `Only ${formatQty(line.available)} can be sold`
                              : undefined
                          }
                        />
                      </VStack>
                    }
                    endContent={
                      <VStack gap={2} align="end">
                        <Text weight="semibold" hasTabularNumbers>
                          {formatInr(line.retailCents * line.quantity)}
                        </Text>
                        <Button
                          type="button"
                          label="Remove"
                          aria-label={`Remove ${line.productName} ${line.sizeMl} ml`}
                          variant="ghost"
                          className="min-h-11"
                          onClick={() => removeLine(line.variantId)}
                        />
                      </VStack>
                    }
                  />
                ))}
              </List>
            )}
            {preview.oilShort.map((row) => (
              <Banner
                key={row.productName}
                status="warning"
                title={`Not enough ${row.productName} oil for all these bottles`}
                description={`They need ${formatQty(row.neededMl)} ml and ${formatQty(Math.max(0, row.freeMl))} ml is free. Lower a quantity or add oil.`}
              />
            ))}
          </VStack>
        ) : null}

        {step === 2 ? (
          <VStack gap={4}>
            <List hasDividers header={`For ${customerName}`}>
              {preview.lines.map((line) => (
                <ListItem
                  key={line.variantId}
                  label={`${line.productName} · ${line.sizeMl} ml`}
                  description={
                    <Text color="secondary" hasTabularNumbers>
                      {formatQty(line.quantity)} × {formatInr(line.retailCents)}
                    </Text>
                  }
                  endContent={
                    <Text hasTabularNumbers>
                      {formatInr(line.retailCents * line.quantity)}
                    </Text>
                  }
                />
              ))}
            </List>
            <Text color="secondary">
              {preview.madeBottles > 0
                ? `${formatQty(preview.madeBottles)} of ${formatQty(preview.bottles)} ${preview.bottles === 1 ? "bottle" : "bottles"} will be made now, using ${formatQty(preview.oilMl)} ml of oil.`
                : "Every bottle is ready."}
            </Text>
            {canRecordPayment ? (
                <VStack gap={4}>
                  <CheckboxInput
                    label={`Customer paid ${formatInr(preview.totalCents)} now`}
                    value={recordPayment}
                    onChange={setRecordPayment}
                  />
                  {recordPayment ? (
                    <Grid columns={{ minWidth: 200, max: 2 }} gap={4}>
                      <Selector
                        label="Payment method"
                        width="100%"
                        value={paymentMethod}
                        onChange={(value) => {
                          if (
                            value === "cash" ||
                            value === "bank_transfer" ||
                            value === "card" ||
                            value === "other"
                          ) {
                            setPaymentMethod(value);
                          }
                        }}
                        options={Object.entries(PAYMENT_METHOD_WORDS).map(
                          ([value, label]) => ({ value, label }),
                        )}
                      />
                      <FormField
                        label="Reference"
                        name="paymentReference"
                        placeholder="UPI or transaction reference"
                        value={paymentReference}
                        onChange={setPaymentReference}
                        error={fieldErrors.paymentReference?.[0]}
                        inputClassName="min-h-11"
                      />
                      <TextAreaField
                        label="Payment note"
                        name="paymentNote"
                        className="col-span-full"
                        rows={2}
                        value={paymentNote}
                        onChange={setPaymentNote}
                        error={fieldErrors.paymentNote?.[0]}
                      />
                    </Grid>
                  ) : null}
                </VStack>
            ) : null}
          </VStack>
        ) : null}
        {error ? <Banner status="error" title={error} role="alert" /> : null}

        <HStack
          gap={4}
          justify="between"
          align="center"
          wrap="wrap"
          className="sticky bottom-0 z-10 border-t border-border bg-[var(--color-background-card)] py-3"
        >
          <VStack gap={0} aria-live="polite">
            <Text color="secondary">
              {formatQty(preview.bottles)} {preview.bottles === 1 ? "bottle" : "bottles"}
            </Text>
            <Text size="xl" weight="semibold" hasTabularNumbers>
              {formatInr(preview.totalCents)}
            </Text>
          </VStack>
          <HStack gap={2}>
            {step > 0 ? (
              <Button
                type="button"
                label="Back"
                variant="secondary"
                className="min-h-11"
                onClick={() => {
                  setError(null);
                  setStep((current) => current - 1);
                }}
              />
            ) : null}
            {step < 2 ? (
              <Button
                key="next"
                type="button"
                label="Next"
                variant="primary"
                className="min-h-11"
                isLoading={pending}
                isDisabled={!canNext}
                onClick={() => {
                  setError(null);
                  if (step === 0) void leaveCustomerStep();
                  else setStep(2);
                }}
              />
            ) : (
              <Button
                key="save"
                type="button"
                label="Save sale"
                variant="primary"
                className="min-h-11"
                isLoading={pending}
                isDisabled={preview.lines.length === 0 || isShort}
                // The second press of a double click on Next lands here.
                onClick={(event) => {
                  if (event.detail < 2) void saveSale();
                }}
              />
            )}
          </HStack>
        </HStack>
      </VStack>
    </Card>
  );
}
