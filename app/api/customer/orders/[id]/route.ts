import { getAuthenticatedCustomerId } from "../../../../lib/customer-auth";
import { apiError, isSameOriginRequest } from "../../../../lib/admin-api";
import { OrderValidationError } from "../../../../lib/order-service";
import { getCatalogueBooks, supabaseRequest } from "../../../../lib/supabase";

type OrderLineInput = {
  bookId: string;
  quantity: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseItems(value: unknown): OrderLineInput[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 25) {
    throw new OrderValidationError("Choose between 1 and 25 book lines.");
  }
  return value.map((item) => {
    if (
      typeof item !== "object" || item === null || Array.isArray(item) ||
      !("bookId" in item) || typeof item.bookId !== "string" ||
      !("quantity" in item) || typeof item.quantity !== "number"
    ) {
      throw new OrderValidationError("Each order line needs a book and quantity.");
    }
    return { bookId: item.bookId, quantity: item.quantity };
  });
}

export async function PATCH(request: Request, context: RouteContext<"/api/customer/orders/[id]">) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Order changes must come from this website." }, { status: 403 });
  }
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to change your order." }, { status: 401 });

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return Response.json({ error: "Order changes are required." }, { status: 400 });
    }
    const items = parseItems(body.items);
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (notes.length > 2000) throw new OrderValidationError("Order notes must be 2,000 characters or fewer.");

    const { id } = await context.params;
    const ownedOrders = await supabaseRequest<Array<{
      request_type: "catalogue" | "typed";
      supply_status: "yet_to_supply" | "supplied" | "cancelled";
    }>>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&customer_id=eq.${encodeURIComponent(customerId)}&select=request_type,supply_status&limit=1`,
    );
    if (!ownedOrders.length) return Response.json({ error: "Order was not found." }, { status: 404 });
    if (ownedOrders[0].request_type === "typed") {
      return Response.json({ error: "Our team must itemize this typed request before it can be changed." }, { status: 409 });
    }
    const existingItems = await supabaseRequest<Array<{ discount_percent: number }>>(
      `/rest/v1/admin_order_items?order_id=eq.${encodeURIComponent(id)}&select=discount_percent&limit=1`,
    );
    const discountPercent = Number(existingItems[0]?.discount_percent ?? 0);

    const catalogueBooks = await getCatalogueBooks();
    const booksById = new Map(catalogueBooks.map((book) => [book.id, book]));
    let pricePending = false;
    const orderItems = items.map((item) => {
      const book = booksById.get(item.bookId);
      if (!book) throw new OrderValidationError("One or more selected books are no longer available.");
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) {
        throw new OrderValidationError("Each book quantity must be between 1 and 1,000.");
      }
      if (book.price === null) pricePending = true;
      return {
        book_id: book.id,
        book_title: book.title,
        quantity: item.quantity,
        unit_price: book.price ?? 0,
        discount_percent: discountPercent,
      };
    });

    const updated = await supabaseRequest<boolean>("/rest/v1/rpc/replace_customer_order_items", {
      method: "POST",
      body: JSON.stringify({
        p_order_id: id,
        p_customer_id: customerId,
        p_items: orderItems,
        p_notes: notes,
        p_price_pending: pricePending,
      }),
    });
    if (!updated) return Response.json({ error: "The order could not be updated." }, { status: 409 });

    const orders = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&customer_id=eq.${encodeURIComponent(customerId)}&select=id,total_amount,pricing_status,supply_status&limit=1`,
    );
    if (!orders.length) return Response.json({ error: "Order was not found." }, { status: 404 });
    const savedItems = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/admin_order_items?order_id=eq.${encodeURIComponent(id)}&select=id,book_title,quantity,unit_price,discount_percent,line_total&order=created_at.asc`,
    );
    return Response.json({ order: { ...orders[0], items: savedItems } });
  } catch (error) {
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The order changes are not valid JSON." }, { status: 400 });
    }
    return apiError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext<"/api/customer/orders/[id]">) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Order cancellation must come from this website." }, { status: 403 });
  }
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to cancel your order." }, { status: 401 });

  try {
    const { id } = await context.params;
    const cancelled = await supabaseRequest<Array<{ id: string }>>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&customer_id=eq.${encodeURIComponent(customerId)}&supply_status=eq.yet_to_supply&select=id`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ supply_status: "cancelled" }),
      },
    );
    if (!cancelled.length) {
      return Response.json({ error: "This order cannot be cancelled. It may already be supplied or closed." }, { status: 409 });
    }
    return Response.json({ cancelled: true });
  } catch (error) {
    return apiError(error);
  }
}
