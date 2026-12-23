import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { deleteCustomerAddress, updateCustomerAddress } from "@/lib/customer-addresses";
import { addressFailure, customerJson, verifiedCustomer } from "@/lib/customer-api";
import { readBoundedJson } from "@/lib/bounded-body";

type Context = Readonly<{ params: Promise<{ id: string }> }>;

// The same answer for a malformed id, a deleted address and someone else's.
const missing = () => customerJson({ error: "That address is no longer saved." }, 404);

async function addressId(context: Context): Promise<string | null> {
  return z.uuid().safeParse((await context.params).id).data ?? null;
}

export async function PUT(request: NextRequest, context: Context): Promise<NextResponse> {
  const customer = await verifiedCustomer(request);
  if (customer instanceof NextResponse) return customer;
  const id = await addressId(context);
  if (!id) return missing();
  try {
    const address = await updateCustomerAddress(
      customer.userId, id, await readBoundedJson(request),
    );
    return address ? customerJson({ address }) : missing();
  } catch (error) {
    return addressFailure(error, "update");
  }
}

export async function DELETE(request: NextRequest, context: Context): Promise<NextResponse> {
  const customer = await verifiedCustomer(request);
  if (customer instanceof NextResponse) return customer;
  const id = await addressId(context);
  if (!id) return missing();
  try {
    return await deleteCustomerAddress(customer.userId, id)
      ? customerJson({ status: "deleted" })
      : missing();
  } catch (error) {
    return addressFailure(error, "deletion");
  }
}
