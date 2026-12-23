import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
  assignAwb,
  createLabel,
  findRoadCouriers,
  isShippingWebhookToken,
  resetShiprocketToken,
  shiprocketConfig,
  ShiprocketError,
  statusFromCarrier,
  stepsToCarrierStatus,
  trackAwb,
} from "./shiprocket";
import { foldBookingEvents } from "./shiprocket-booking-state";

const settings = {
  SHIPPING_PROVIDER: "shiprocket",
  SHIPROCKET_API_EMAIL: "api@example.invalid",
  SHIPROCKET_API_PASSWORD: "unit-test-password",
  SHIPPING_WEBHOOK_TOKEN: "unit-test-webhook-token-0123456789",
};
const parcel = { weightGrams: 480, lengthCm: 18, breadthCm: 12, heightCm: 8 };

type Reply = { status?: number; body?: unknown };
let calls: Array<{ method: string; url: URL; authorization: string | null }>;

function answer(replies: (path: string, count: number) => Reply) {
  const seen = new Map<string, number>();
  mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const path = url.pathname.replace("/v1/external", "");
    calls.push({ method: init.method ?? "GET", url, authorization: new Headers(init.headers).get("authorization") });
    const count = (seen.get(path) ?? 0) + 1;
    seen.set(path, count);
    if (path === "/auth/login") return Response.json({ token: `token-${count}` });
    const { status = 200, body } = replies(path, count);
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
}

describe("Shiprocket settings", () => {
  it("stays off until all four settings are present", () => {
    assert.ok(shiprocketConfig(settings));
    for (const name of Object.keys(settings)) {
      assert.equal(shiprocketConfig({ ...settings, [name]: "" }), null, name);
    }
    assert.equal(shiprocketConfig({ ...settings, SHIPPING_WEBHOOK_TOKEN: "short" }), null);
    assert.equal(shiprocketConfig({ ...settings, SHIPPING_PROVIDER: "other" }), null);
  });

  it("accepts only the exact webhook token", () => {
    const config = shiprocketConfig(settings);
    assert.ok(config);
    assert.equal(isShippingWebhookToken(settings.SHIPPING_WEBHOOK_TOKEN, config), true);
    for (const wrong of [null, "", "x", `${settings.SHIPPING_WEBHOOK_TOKEN}x`]) {
      assert.equal(isShippingWebhookToken(wrong, config), false);
    }
  });
});

describe("Shiprocket client", { concurrency: false }, () => {
  const saved = { ...process.env };
  beforeEach(() => {
    calls = [];
    resetShiprocketToken();
    Object.assign(process.env, settings);
  });
  afterEach(() => {
    mock.restoreAll();
    for (const name of Object.keys(settings)) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  const courier = { courier_company_id: 43, courier_name: "Road One", is_surface: true, blocked: 0, rate: 54.5, etd: "Jan 02, 2027" };
  const search = { pickupPin: "500084", deliveryPin: "506001", parcel, declaredValueMinor: 129_900 };

  it("asks for prepaid road couriers and drops air, blocked and unreadable ones", async () => {
    answer(() => ({ body: { data: { available_courier_companies: [
      { ...courier, courier_company_id: 9, courier_name: "Road Dear", rate: "80" },
      { ...courier, courier_company_id: 1, courier_name: "Air", is_surface: false, rate: 10 },
      { ...courier, courier_company_id: 2, courier_name: "Blocked", blocked: 1, rate: 10 },
      { courier_company_id: 3, courier_name: "No mode", rate: 10 },
      courier,
    ] } } }));
    assert.deepEqual(await findRoadCouriers(search), [
      { id: "43", name: "Road One", rateMinor: 5_450, expectedBy: "Jan 02, 2027" },
      { id: "9", name: "Road Dear", rateMinor: 8_000, expectedBy: "Jan 02, 2027" },
    ]);
    const query = calls.at(-1)?.url.searchParams;
    assert.equal(query?.get("cod"), "0");
    assert.equal(query?.get("mode"), "Surface");
    assert.equal(query?.get("weight"), "0.480");
    assert.equal(query?.get("declared_value"), "1299");
  });

  it("signs in once, and once more only when the token has expired", async () => {
    answer((path, count) => (count === 2 ? { status: 401 } : { body: { data: null } }));
    assert.deepEqual(await findRoadCouriers(search), []);
    assert.deepEqual(await findRoadCouriers(search), []);
    assert.deepEqual(calls.filter((call) => !call.url.pathname.endsWith("/auth/login")).map((call) => call.authorization), [
      "Bearer token-1", "Bearer token-1", "Bearer token-2",
    ]);
  });

  it("treats a 200 answer without an AWB as a refusal and never repeats a POST", async () => {
    answer(() => ({ body: { awb_assign_status: 0, response: { data: { awb_assign_error: "Please <b>recharge</b> your wallet" } } } }));
    await assert.rejects(assignAwb("15151515", "43"), (error: unknown) =>
      error instanceof ShiprocketError && error.message === "Shiprocket gave no tracking number: Please recharge your wallet");
    assert.equal(calls.filter((call) => call.url.pathname.endsWith("/assign/awb")).length, 1);
    answer(() => ({ status: 502 }));
    await assert.rejects(assignAwb("15151515", "43"), (error: unknown) => error instanceof ShiprocketError && !error.isDefinite);
  });

  it("opens only an https label", async () => {
    answer(() => ({ body: { label_created: 1, label_url: "javascript:alert(1)" } }));
    await assert.rejects(createLabel("1"), ShiprocketError);
    answer(() => ({ body: { label_created: 1, label_url: "https://labels.example/1.pdf" } }));
    assert.equal(await createLabel("1"), "https://labels.example/1.pdf");
  });

  it("reads the shipment status, not the courier's own code, and refuses another parcel's answer", async () => {
    const tracking = (awb: string) => ({ body: { tracking_data: {
      track_status: 1,
      shipment_status: 7,
      shipment_track: [{ awb_code: awb, current_status: "Delivered" }],
      shipment_track_activities: [{ date: "2027-01-02 11:37:00", location: "Hanumakonda", status: "DLVD" }],
    } } });
    answer(() => tracking("AWB1"));
    assert.deepEqual(await trackAwb("AWB1"), { statusId: 7, label: "Delivered", location: "Hanumakonda", occurredAt: "2027-01-02 11:37:00" });
    await assert.rejects(trackAwb("AWB2"), ShiprocketError);
    answer(() => ({ body: { tracking_data: { track_status: 0, error: "No activities" } } }));
    assert.equal(await trackAwb("AWB1"), null);
  });
});

describe("courier status rules", () => {
  it("maps the documented ids and leaves the rest for staff", () => {
    assert.equal(statusFromCarrier(19), "booked");
    assert.equal(statusFromCarrier(18), "shipped");
    assert.equal(statusFromCarrier(17), "out_for_delivery");
    assert.equal(statusFromCarrier(21), "delivery_failed");
    assert.equal(statusFromCarrier(7), "delivered");
    assert.equal(statusFromCarrier(9), "rto");
    for (const id of [8, 12, 16, 24, 25, 999]) assert.equal(statusFromCarrier(id), null);
  });

  it("never moves a parcel back and records shipped before a later status", () => {
    assert.deepEqual(stepsToCarrierStatus("booked", "delivered"), ["shipped", "delivered"]);
    assert.deepEqual(stepsToCarrierStatus("booked", "shipped"), ["shipped"]);
    assert.deepEqual(stepsToCarrierStatus("delivery_failed", "out_for_delivery"), ["out_for_delivery"]);
    assert.deepEqual(stepsToCarrierStatus("out_for_delivery", "shipped"), []);
    assert.deepEqual(stepsToCarrierStatus("delivered", "rto"), []);
    assert.deepEqual(stepsToCarrierStatus("shipped", "shipped"), []);
    assert.deepEqual(stepsToCarrierStatus("packed", "delivered"), []);
    assert.deepEqual(stepsToCarrierStatus("shipped", null), []);
  });
});

describe("booking state", () => {
  const event = (metadata: Record<string, string | number>, trackingNumber: string | null = null) =>
    ({ metadata, trackingNumber, recordedAt: new Date("2027-01-01T00:00:00Z") });
  const started = (attempt: number) => event({
    shiprocket_attempt: attempt, shiprocket_step: "started", shiprocket_reference: `PA-1-${attempt}`,
    weight_grams: 480, length_cm: 18, breadth_cm: 12, height_cm: 8,
  });

  it("keeps the created order across a second run and forgets it once released", () => {
    const created = event({ shiprocket_attempt: 1, shiprocket_step: "created", shiprocket_order_id: "16", shiprocket_shipment_id: "15" });
    const paused = event({ shiprocket_attempt: 1, shiprocket_step: "paused" });
    const second = foldBookingEvents([started(1), created, paused, started(1)]);
    assert.equal(second.active?.orderId, "16");
    assert.ok(second.active?.runningSince);
    assert.equal(second.runs, 2);
    const booked = foldBookingEvents([started(1), created, event({ shiprocket_attempt: 1 }, "AWB1")]);
    assert.equal(booked.active?.awb, "AWB1");
    assert.equal(booked.active?.runningSince, null);
    const released = foldBookingEvents([started(1), created, event({ shiprocket_attempt: 1, shiprocket_step: "released" })]);
    assert.deepEqual([released.active, released.attempts], [null, 1]);
  });
});
