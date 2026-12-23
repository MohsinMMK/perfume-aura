import assert from "node:assert/strict";
import test from "node:test";
import {
  invoiceStatusEnum,
  notificationOutboxStatusEnum,
  orderPaymentStateEnum,
  orderStatusEnum,
  paymentMethodEnum,
  publicationStatusEnum,
  refundStatusEnum,
  returnStatusEnum,
  reviewStatusEnum,
  inquiryStatusEnum,
  shipmentStatusEnum,
  stockMovementTypeEnum,
} from "@perfume-aura/db";
import { PAYMENT_METHOD_WORDS, statusWord, type StatusKind } from "./status-words";

const codes: Partial<Record<StatusKind, readonly string[]>> = {
  invoice: invoiceStatusEnum.enumValues,
  email: notificationOutboxStatusEnum.enumValues,
  order: orderStatusEnum.enumValues,
  orderPayment: orderPaymentStateEnum.enumValues,
  shipment: shipmentStatusEnum.enumValues,
  refund: refundStatusEnum.enumValues,
  customerReturn: returnStatusEnum.enumValues,
  publication: publicationStatusEnum.enumValues,
  review: reviewStatusEnum.enumValues,
  message: inquiryStatusEnum.enumValues,
  movement: stockMovementTypeEnum.enumValues,
};

test("every stored status has words", () => {
  for (const [kind, values] of Object.entries(codes)) {
    for (const code of values) {
      const word = statusWord(kind as StatusKind, code as never);
      assert.ok(word?.label, `${kind}.${code} has no words`);
      assert.doesNotMatch(word.label, /_/, `${kind}.${code}`);
    }
  }
  assert.deepEqual(
    Object.keys(PAYMENT_METHOD_WORDS).sort(),
    [...paymentMethodEnum.enumValues].sort(),
  );
});
