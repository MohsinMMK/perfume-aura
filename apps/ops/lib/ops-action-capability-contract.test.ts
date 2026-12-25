import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { hasOpsCapability } from "./ops-access";

const currentDirectory = dirname(fileURLToPath(import.meta.url));

async function sourceFile(name: string): Promise<string> {
  return readFile(resolve(currentDirectory, name), "utf8");
}

function exportedFunction(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  assert.notEqual(start, -1, `${name} must exist`);
  const next = source.indexOf("\nexport async function ", start + 1);
  return source.slice(start, next === -1 ? source.length : next);
}

describe("direct operations action capability boundaries", () => {
  it("authorizes sensitive server actions before accepting caller data", async () => {
    const [commerce, customers, products, staff, stock, production] = await Promise.all([
      sourceFile("commerce.ts"),
      sourceFile("customers.ts"),
      sourceFile("products.ts"),
      sourceFile("staff-operations.ts"),
      sourceFile("stock.ts"),
      sourceFile("production.ts"),
    ]);
    const actions = [
      {
        source: commerce,
        name: "updateShipmentAction",
        capability: "commerce.shipments.update",
        input: "shipmentUpdateSchema.safeParse",
      },
      {
        source: commerce,
        name: "clearShipmentTrackingAction",
        capability: "commerce.shipments.update",
        input: "shipmentTrackingClearSchema.safeParse",
      },
      ...[
        { name: "findRoadCouriersAction", input: "courierSearchSchema.safeParse" },
        { name: "bookShipmentAction", input: "shipmentBookingSchema.safeParse" },
        { name: "cancelBookingAction", input: "bookingCancelSchema.safeParse" },
        { name: "schedulePickupAction", input: "bookedParcelSchema.safeParse" },
        { name: "refreshTrackingAction", input: "bookedParcelSchema.safeParse" },
        { name: "getShippingLabelAction", input: "bookedParcelSchema.safeParse" },
      ].map((action) => ({ ...action, source: commerce, capability: "commerce.shipments.update" })),
      {
        source: commerce,
        name: "updateCatalogVariantPriceAction",
        capability: "catalog.manage-commercials",
        input: "catalogVariantPriceSchema.safeParse",
      },
      {
        source: commerce,
        name: "requestRefundAction",
        capability: "commerce.refunds.manage",
        input: "refundRequestSchema.safeParse",
      },
      {
        source: commerce,
        name: "resendRefundAction",
        capability: "commerce.refunds.manage",
        input: "refundResendSchema.safeParse",
      },
      {
        source: commerce,
        name: "cancelOrderAction",
        capability: "commerce.refunds.manage",
        input: "orderCancelSchema.safeParse",
      },
      {
        source: commerce,
        name: "receiveReturnedParcelAction",
        capability: "commerce.shipments.update",
        input: "parcelReceivedSchema.safeParse",
      },
      {
        source: commerce,
        name: "sendOrderAgainAction",
        capability: "commerce.shipments.update",
        input: "orderResendSchema.safeParse",
      },
      {
        source: commerce,
        name: "updateCommerceReturnStatusAction",
        capability: "commerce.support.manage",
        input: "returnStatusSchema.safeParse",
      },
      {
        source: commerce,
        name: "updateShippingServiceabilityAction",
        capability: "commerce.release-gates.manage",
        input: "shippingServiceabilityFormSchema.safeParse",
      },
      {
        source: commerce,
        name: "previewShippingServiceabilityImportAction",
        capability: "commerce.release-gates.manage",
        input: "serviceabilityImportSchema.safeParse",
      },
      {
        source: commerce,
        name: "importShippingServiceabilityAction",
        capability: "commerce.release-gates.manage",
        input: "serviceabilityImportSchema.safeParse",
      },
      {
        source: customers,
        name: "archiveCustomerAction",
        capability: "customers.archive",
        input: "archiveCustomerSchema.safeParse",
      },
      {
        source: customers,
        name: "restoreCustomerAction",
        capability: "customers.archive",
        input: "archiveCustomerSchema.safeParse",
      },
      {
        source: products,
        name: "updateVariantAction",
        capability: "catalog.manage-commercials",
        input: "updateVariantSchema.safeParse",
      },
      {
        source: stock,
        name: "adjustStockAction",
        capability: "stock.adjust",
        input: "adjustStockSchema.safeParse",
      },
      {
        source: stock,
        name: "damageStockAction",
        capability: "stock.adjust",
        input: "damageStockSchema.safeParse",
      },
      {
        source: staff,
        name: "inviteStaffAction",
        capability: "security.staff.manage",
        input: "staffInviteSchema.safeParse",
      },
      {
        source: staff,
        name: "deactivateStaffAction",
        capability: "security.staff.manage",
        input: "staffUserIdSchema.safeParse",
      },
      {
        source: production,
        name: "createSeriesAction",
        capability: "catalog.manage-commercials",
        input: "createSeriesSchema.safeParse",
      },
      {
        source: production,
        name: "saveSeriesSizeAction",
        capability: "catalog.manage-commercials",
        input: "seriesSizeSchema.safeParse",
      },
      {
        source: production,
        name: "assignProductSeriesAction",
        capability: "catalog.manage-commercials",
        input: "assignProductSeriesSchema.safeParse",
      },
      {
        source: production,
        name: "createSupplyAction",
        capability: "stock.adjust",
        input: "createSupplySchema.safeParse",
      },
      {
        source: production,
        name: "receiveSupplyAction",
        capability: "stock.receive",
        input: "receiveSupplySchema.safeParse",
      },
      {
        source: production,
        name: "adjustSupplyAction",
        capability: "stock.adjust",
        input: "adjustSupplySchema.safeParse",
      },
    ];

    for (const action of actions) {
      const body = exportedFunction(action.source, action.name);
      const authorization = body.indexOf(
        `await requireCapability("${action.capability}")`,
      );
      const validation = body.indexOf(action.input);
      assert.ok(authorization >= 0, `${action.name} must require ${action.capability}`);
      assert.ok(validation >= 0, `${action.name} must validate its payload`);
      assert.ok(
        authorization < validation,
        `${action.name} must authorize before parsing caller-controlled input`,
      );
    }
  });

  it("keeps stock and perfume reads behind authorized callers", async () => {
    const [bottles, supplies, summary, stock, production, products] = await Promise.all(
      ["bottles.ts", "supplies.ts", "perfume-summary.ts", "stock.ts", "production.ts", "products.ts"].map(sourceFile),
    );
    // Every export of a "use server" module is callable from a browser.
    for (const source of [bottles, supplies, summary]) assert.doesNotMatch(source!, /^["']use server["']/m);
    const costRule = 'hasOpsCapability(session.user.role, "stock.view-cost")';
    for (const [source, name, capability] of [
      [stock, "listBottles", "stock.view"],
      [stock, "getBottleTotals", "stock.view"],
      [stock, "listLowStock", "stock.view"],
      [stock, "listBottleHistory", "stock.view"],
      [stock, "getLowStockCount", "stock.view"],
      [production, "listSupplies", "stock.view"],
      [production, "listSupplyUsage", "stock.view"],
      [production, "listSupplyHistory", "stock.view"],
      [production, "listMaterialAlerts", "stock.view"],
      [products, "listProducts", "catalog.view"],
      [products, "getPerfumeActivity", "catalog.view"],
    ] as const) {
      const body = exportedFunction(source!, name);
      const authorization = body.indexOf(`await requireCapability("${capability}")`);
      const read = body.search(/\b(?:read[A-Z]\w+|countLowStock)\(|\bdb\b/);
      assert.ok(authorization >= 0 && read > authorization, `${name} must authorize before reading`);
    }
    assert.ok(exportedFunction(stock!, "listBottleHistory").includes(costRule));
    assert.ok(exportedFunction(production!, "listSupplyHistory").includes(costRule));
    assert.match(
      exportedFunction(production!, "assignProductSeriesAction"),
      /\(transaction\) => moveSeriesCollection\(transaction, productId\)/,
    );
  });

  it("requires paid state without letting shipment updates mutate payment", async () => {
    const [commerce, shipmentsSource] = await Promise.all([
      sourceFile("commerce.ts"),
      sourceFile("commerce-shipments.ts"),
    ]);
    const action = exportedFunction(commerce, "updateShipmentAction");
    const shipment = exportedFunction(shipmentsSource, "applyShipmentChange");
    const clear = exportedFunction(shipmentsSource, "clearShipmentTracking");

    assert.match(action, /applyShipmentUpdate\(parsed\.data, session\.user\.id\)/);
    assert.match(shipment, /paymentState: commerceOrders\.paymentState/);
    // Payment rules guard a status change only, so a correction stays possible.
    assert.match(shipment, /if \(statusChanged && hasKey\(orderTransitionSources, input\.status\)\)/);
    assert.match(shipment, /if \(!PAID_STATES\.includes\(order\.paymentState\)\)/);
    // A partly refunded order still ships; staff never send one refunded in full.
    assert.match(shipment, /isSending && isStaffChoice && await isOrderRefundCovered\(transaction, order\.id\)/);
    assert.match(shipmentsSource, /const PAID_STATES: readonly string\[\] = \["paid", "partially_refunded", "refunded"\]/);
    for (const body of [action, shipment, clear]) {
      assert.doesNotMatch(body, /\.set\(\{[^}]*paymentState/s);
      assert.doesNotMatch(body, /paymentAttempts|commerceRefunds/);
    }
  });

  it("keeps the shipment write path out of the browser-callable action surface", async () => {
    const [commerce, shipmentsSource] = await Promise.all([
      sourceFile("commerce.ts"),
      sourceFile("commerce-shipments.ts"),
    ]);
    // Every export of a "use server" module is a callable action; the write
    // path must stay in a plain module reached only after authorization.
    assert.doesNotMatch(shipmentsSource, /^["']use server["']/m);
    assert.doesNotMatch(commerce, /export \{[^}]*(applyShipmentUpdate|clearShipmentTracking)/s);
    // Both actions turn a refusal into field errors through the tested helper.
    const updateAction = exportedFunction(commerce, "updateShipmentAction");
    assert.match(updateAction, /runCommerceChange\(\(\) => applyShipmentUpdate\(parsed\.data, session\.user\.id\)\)/);
    const clearAction = exportedFunction(commerce, "clearShipmentTrackingAction");
    assert.match(clearAction, /runCommerceChange\(\(\) => clearShipmentTracking\(parsed\.data, session\.user\.id\)\)/);
    // Both core functions refuse a stale form against the locked row.
    for (const name of ["applyShipmentChange", "clearShipmentTracking"]) {
      assert.match(exportedFunction(shipmentsSource, name), /assertShipmentUnchanged\(shipment, input\.expectedUpdatedAt\)/);
    }
  });

  it("reads order detail only after authorization, from a plain module", async () => {
    const [commerce, detailSource] = await Promise.all([
      sourceFile("commerce.ts"),
      sourceFile("commerce-order-detail.ts"),
    ]);
    assert.doesNotMatch(detailSource, /^["']use server["']/m);
    assert.doesNotMatch(commerce, /export \{[^}]*readCommerceOrderDetail/s);
    const read = exportedFunction(commerce, "getCommerceOrderDetail");
    const authorization = read.indexOf('await requireCapability("commerce.view")');
    const detail = read.indexOf("readCommerceOrderDetail(");
    assert.ok(authorization >= 0 && authorization < detail, "order detail must authorize first");
    assert.match(read, /hasOpsCapability\(session\.user\.role, "commerce\.refunds\.manage"\)/);
  });

  it("audits every shipment change inside the shipment transaction", async () => {
    const shipmentsSource = await sourceFile("commerce-shipments.ts");
    for (const name of ["applyShipmentUpdate", "clearShipmentTracking"]) {
      assert.match(exportedFunction(shipmentsSource, name), /return db\.transaction\(/, `${name} must use one transaction`);
    }
    assert.match(
      exportedFunction(shipmentsSource, "applyShipmentUpdate"),
      /db\.transaction\(\(transaction\) => applyShipmentChange\(transaction, input,/,
    );
    for (const name of ["applyShipmentChange", "clearShipmentTracking"]) {
      const body = exportedFunction(shipmentsSource, name);
      assert.match(body, /transaction\.insert\(opsAuditEvents\)/, `${name} must audit inside its transaction`);
      assert.doesNotMatch(body, /appendOpsAuditEvent/);
    }
    for (const action of [
      "commerce.shipment.status_updated",
      "commerce.shipment.cancelled",
      "commerce.shipment.tracking_updated",
      "commerce.shipment.tracking_cleared",
    ]) {
      assert.ok(shipmentsSource.includes(`"${action}"`), `${action} must be recorded`);
    }
  });

  it("lets staff update shipments but never refunds or finance", () => {
    assert.equal(hasOpsCapability("staff", "commerce.view"), true);
    assert.equal(hasOpsCapability("staff", "commerce.shipments.update"), true);
    for (const capability of ["commerce.refunds.manage", "finance.view", "payments.record"] as const) {
      assert.equal(hasOpsCapability("staff", capability), false, `staff must not hold ${capability}`);
    }
    assert.equal(hasOpsCapability("user", "commerce.shipments.update"), false);
  });

  it("keeps an ambiguous refund reserved until provider reconciliation", async () => {
    const refunds = await sourceFile("commerce-refunds.ts");
    const send = exportedFunction(refunds, "sendRefund");

    assert.match(send, /providerStatus: "REQUEST_UNKNOWN"/);
    assert.match(send, /status: "processing"/);
    assert.match(refunds, /Do not submit another refund/);
  });

  it("keeps cancel, refund, return and list reads behind authorized actions that name the actor", async () => {
    const commerce = await sourceFile("commerce.ts");
    for (const name of [
      "commerce-order-cancel.ts",
      "commerce-order-resend.ts",
      "commerce-refunds.ts",
      "commerce-returns.ts",
      "commerce-order-list.ts",
    ]) {
      assert.doesNotMatch(await sourceFile(name), /^["']use server["']/m, `${name} must not be browser-callable`);
    }
    assert.doesNotMatch(
      commerce,
      /export \{[^}]*(cancelPaidOrder|prepareRefund|sendRefund|updateReturnStatus|receiveReturnedParcel|sendOrderAgain|readCommerceOrders)/s,
    );
    for (const [action, call] of [
      ["requestRefundAction", "prepareRefund(parsed.data, session.user.id)"],
      ["resendRefundAction", "prepareRefundResend(parsed.data.refundId, session.user.id)"],
      ["cancelOrderAction", "cancelPaidOrder(parsed.data, session.user.id)"],
      ["receiveReturnedParcelAction", "receiveReturnedParcel(parsed.data, session.user.id)"],
      ["sendOrderAgainAction", "sendOrderAgain(parsed.data, session.user.id)"],
      ["updateCommerceReturnStatusAction", "updateReturnStatus(parsed.data, session.user.id)"],
    ] as const) {
      assert.ok(exportedFunction(commerce, action).includes(call), `${action} must record who acted`);
    }
    const list = exportedFunction(commerce, "listCommerceOrders");
    assert.ok(list.indexOf('requireCapability("commerce.view")') < list.indexOf("readCommerceOrders("));
    assert.match(list, /canManagePayments: hasOpsCapability\(session\.user\.role, "commerce\.refunds\.manage"\)/);
  });

  it("never enables invitations without mandatory two-factor enrollment", async () => {
    const staff = await sourceFile("staff-operations.ts");
    const invite = exportedFunction(staff, "inviteStaffAction");
    const invitationsGate = invite.indexOf("areOpsStaffInvitesEnabled()");
    const twoFactorGate = invite.indexOf("isOpsTwoFactorRequired()");
    const validation = invite.indexOf("staffInviteSchema.safeParse");

    assert.ok(invitationsGate >= 0);
    assert.ok(twoFactorGate > invitationsGate);
    assert.ok(validation > twoFactorGate);
  });
});
