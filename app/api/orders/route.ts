import { apiError, isSameOriginRequest } from "../../lib/admin-api";
import { customerContactMigrationError, isMissingContactPersonColumn } from "../../lib/customer-contact";
import { createCustomerOrder, createCustomerTextRequest, OrderValidationError } from "../../lib/order-service";
import { isSupabaseConfigured } from "../../lib/supabase";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Order requests must come from this website." }, { status: 403 });
  }
  if (!isSupabaseConfigured()) {
    return Response.json({ error: "Online ordering is temporarily unavailable." }, { status: 503 });
  }

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return Response.json({ error: "Order details are required." }, { status: 400 });
    }
    if (readString(body, "website")) {
      return Response.json({ error: "The order could not be submitted." }, { status: 400 });
    }

    const rawItems = body.items;
    if (!Array.isArray(rawItems)) {
      return Response.json({ error: "Choose books or describe your request in the order notes." }, { status: 400 });
    }
    const items = rawItems.map((item) => {
      if (!isRecord(item) || typeof item.bookId !== "string" || typeof item.quantity !== "number") {
        throw new OrderValidationError("Each order line needs a book and quantity.");
      }
      return { bookId: item.bookId, quantity: item.quantity };
    });

    const contact = {
      name: readString(body, "name"),
      contactPerson: readString(body, "contactPerson"),
      email: readString(body, "email"),
      phone: readString(body, "phone"),
      school: readString(body, "school"),
      location: readString(body, "location"),
    };
    const notes = readString(body, "notes");
    if (!items.length && !notes.trim()) {
      return Response.json({ error: "Choose at least one book or describe your request in the order notes." }, { status: 400 });
    }

    const order = items.length
      ? await createCustomerOrder({
          ...contact,
          notes,
          items,
          allowUnpriced: true,
          orderSource: "customer",
        })
      : await createCustomerTextRequest({ ...contact, request: notes });
    return Response.json({
      orderId: order.id,
      totalAmount: order.totalAmount,
      requestType: order.requestType,
      pricingStatus: order.pricingStatus,
      items: order.items.map((item) => ({
        title: item.title,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
    }, { status: 201 });
  } catch (error) {
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The order request is not valid JSON." }, { status: 400 });
    }
    if (
      isMissingContactPersonColumn(error)
      || (error instanceof Error && (
        error.message.includes("create_customer_order_with_contact")
        || error.message.includes("create_customer_order_for_existing_customer_with_contact")
        || error.message.includes("create_customer_text_request_with_contact")
      ))
    ) {
      return Response.json({ error: customerContactMigrationError }, { status: 503 });
    }
    return apiError(error);
  }
}
