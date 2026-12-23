import { NextResponse, type NextRequest } from "next/server";
import { AddressBookFullError, createCustomerAddress } from "@/lib/customer-addresses";
import { addressFailure, customerJson, verifiedCustomer } from "@/lib/customer-api";
import { readBoundedJson } from "@/lib/bounded-body";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const customer = await verifiedCustomer(request);
  if (customer instanceof NextResponse) return customer;
  try {
    const address = await createCustomerAddress(customer.userId, await readBoundedJson(request));
    return customerJson({ address }, 201);
  } catch (error) {
    if (error instanceof AddressBookFullError) return customerJson({ error: error.message }, 409);
    return addressFailure(error, "save");
  }
}
