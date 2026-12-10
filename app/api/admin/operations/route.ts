import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { customerContactMigrationError, isMissingContactPersonColumn } from "../../../lib/customer-contact";
import {
  createReceiptConfirmationToken,
  sendPaymentConfirmationEmail,
  sendOrderDiscountEmail,
  sendReceiptConfirmationEmail,
} from "../../../lib/order-notifications";
import { OrderValidationError, createCustomerOrder } from "../../../lib/order-service";
import {
  calculateOrderPaymentSummary,
  calculateOrderTotals,
  isOrderDiscountRate,
} from "../../../lib/order-pricing";
import { getCatalogueBooks, supabaseRequest } from "../../../lib/supabase";

type OrderItem = {
  id: string;
  order_id: string;
  book_id: string | null;
  book_title: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  line_total: number;
};

type AdminOrder = {
  id: string;
  customer_id: string | null;
  customer_email: string;
  customer_name: string;
  contact_person: string;
  school: string;
  phone: string;
  location: string;
  book_title: string;
  book_id: string | null;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  total_amount: number;
  amount_paid: number;
  request_type: "catalogue" | "typed";
  order_source: "customer" | "admin" | "legacy";
  pricing_status: "pending" | "confirmed";
  supply_status: "yet_to_supply" | "supplied" | "cancelled";
  fulfillment_status: "new" | "confirmed" | "preparing" | "supplied" | "received" | "cancelled";
  delivery_issue_status: "none" | "open" | "resolved";
  delivery_issue_message: string;
  delivery_issue_reported_at: string | null;
  delivery_issue_resolved_at: string | null;
  notes: string;
  receipt_confirmation_token_hash: string | null;
  receipt_confirmation_sent_at: string | null;
  customer_confirmed_at: string | null;
  created_at: string;
};

type OrderPayment = {
  id: string;
  order_id: string;
  customer_id: string | null;
  amount: number;
  payment_method: "momo" | "bank" | "cash" | "legacy";
  reference: string;
  notes: string;
  status: "pending" | "confirmed" | "rejected";
  submitted_by: "customer" | "admin";
  confirmed_at: string | null;
  created_at: string;
};

type OrderReturn = {
  id: string;
  order_id: string;
  customer_id: string;
  reason: string;
  status: "requested" | "received" | "rejected";
  credit_amount: number;
  created_at: string;
  received_at: string | null;
};

type OrderReturnItem = {
  id: string;
  return_id: string;
  order_item_id: string;
  book_title: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type StockMovement = {
  id: string;
  order_id: string | null;
  return_id: string | null;
  book_id: string | null;
  book_title: string;
  movement_type: "incoming" | "supplied" | "adjustment" | "returned";
  quantity: number;
  notes: string;
  created_at: string;
};

type StockBalance = {
  book_id: string;
  book_title: string;
  available_quantity: number;
};

type StockSummary = {
  total_available: number;
  total_incoming: number;
  total_supplied: number;
  total_returned: number;
  net_adjustments: number;
};

type AdminExpense = {
  id: string;
  description: string;
  category: string;
  amount: number;
  amount_paid: number;
  due_date: string | null;
  status: "paid" | "part_paid" | "unpaid";
  notes: string;
  created_at: string;
};

type AdminCreditRequest = {
  id: string;
  order_id: string;
  customer_id: string;
  amount: number;
  notes: string;
  status: "requested" | "approved" | "rejected";
  reviewed_by: string;
  reviewed_at: string | null;
  created_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(record: Record<string, unknown>, key: string, max = 240) {
  const value = typeof record[key] === "string" ? record[key].trim() : "";
  return value.length <= max ? value : "";
}

function number(record: Record<string, unknown>, key: string, fallback = 0) {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function parseOrderItems(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (!isRecord(item) || typeof item.bookId !== "string" || typeof item.quantity !== "number") {
      throw new OrderValidationError("Each order line needs a book and quantity.");
    }
    return { bookId: item.bookId, quantity: item.quantity };
  });
}

async function loadOrdersWithItems() {
  const [orders, items, payments, returns] = await Promise.all([
    supabaseRequest<AdminOrder[]>("/rest/v1/admin_orders?select=*&order=created_at.desc"),
    supabaseRequest<OrderItem[]>("/rest/v1/admin_order_items?select=*&order=created_at.asc"),
    supabaseRequest<OrderPayment[]>("/rest/v1/admin_order_payments?select=*&order=created_at.desc"),
    supabaseRequest<OrderReturn[]>("/rest/v1/admin_order_returns?select=*&order=created_at.desc"),
  ]);
  const returnItems = returns.length
    ? await supabaseRequest<OrderReturnItem[]>(
      `/rest/v1/admin_order_return_items?return_id=in.(${returns.map((record) => record.id).join(",")})&select=*`,
    )
    : [];
  const itemsByOrder = new Map<string, OrderItem[]>();
  for (const item of items) {
    const orderItems = itemsByOrder.get(item.order_id) ?? [];
    orderItems.push(item);
    itemsByOrder.set(item.order_id, orderItems);
  }
  return orders.map((order) => ({
    ...order,
    items: itemsByOrder.get(order.id) ?? [],
    payments: payments.filter((payment) => payment.order_id === order.id),
    returns: returns
      .filter((record) => record.order_id === order.id)
      .map((record) => ({
        ...record,
        items: returnItems.filter((item) => item.return_id === record.id),
      })),
  }));
}

async function loadOrderWithItems(id: string) {
  const orders = await loadOrdersWithItems();
  return orders.find((order) => order.id === id) ?? null;
}

async function loadStockBalances() {
  return supabaseRequest<StockBalance[]>("/rest/v1/rpc/admin_stock_balances", {
    method: "POST",
    body: "{}",
  });
}

async function loadStockSummary() {
  const [summary] = await supabaseRequest<StockSummary[]>("/rest/v1/rpc/admin_stock_summary", {
    method: "POST",
    body: "{}",
  });
  if (!summary) throw new Error("Could not load the stock movement summary.");
  return summary;
}

async function loadStockBalancesAfterOrderUpdate() {
  try {
    const [stockBalances, stockSummary] = await Promise.all([loadStockBalances(), loadStockSummary()]);
    return { stockBalances, stockSummary, warning: null };
  } catch (error) {
    console.error("Order status was updated, but stock balances could not be refreshed:", error);
    return {
      stockBalances: undefined,
      stockSummary: undefined,
      warning: "Order status was updated, but stock balances could not be refreshed. Reload the page.",
    };
  }
}

type LoadedAdminOrder = NonNullable<Awaited<ReturnType<typeof loadOrderWithItems>>>;

async function notifyCustomerOfOrderDiscount(
  order: LoadedAdminOrder,
  discountPercent: number,
  baseUrl: string,
) {
  if (!order.customer_email) {
    return "The order pricing was saved, but this customer has no email address.";
  }

  const items = order.items.map((item) => ({
    quantity: Number(item.quantity),
    unitPrice: Number(item.unit_price),
  }));
  const subtotal = calculateOrderTotals(items, 0).subtotal;
  const totals = calculateOrderTotals(items, discountPercent);
  const paymentSummary = calculateOrderPaymentSummary(
    totals.total,
    Number(order.amount_paid),
    order.payments
      .filter((payment) => payment.status === "pending")
      .map((payment) => Number(payment.amount)),
  );

  try {
    await sendOrderDiscountEmail({
      email: order.customer_email,
      customerName: order.customer_name,
      orderId: order.id,
      items: order.items.map((item) => ({
        title: item.book_title,
        quantity: Number(item.quantity),
        lineTotal: Number(item.line_total),
      })),
      discountPercent,
      subtotal,
      discountAmount: Math.max(0, subtotal - totals.total),
      totalAmount: totals.total,
      amountPaid: paymentSummary.paid,
      balanceDue: paymentSummary.balance,
      baseUrl,
    });
    return null;
  } catch (emailError) {
    console.error("Could not send order discount email:", emailError);
    const message = emailError instanceof Error ? emailError.message : "The discount email could not be sent.";
    return `The order pricing was saved, but the customer email could not be sent: ${message}`;
  }
}

export async function GET() {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;
  try {
    const [orders, stock, stockBalances, stockSummary, expenses] = await Promise.all([
      loadOrdersWithItems(),
      supabaseRequest<StockMovement[]>("/rest/v1/stock_movements?select=*&order=created_at.desc&limit=200"),
      loadStockBalances(),
      loadStockSummary(),
      supabaseRequest<AdminExpense[]>("/rest/v1/admin_expenses?select=*&order=created_at.desc"),
    ]);
    let workflowSchemaReady = true;
    let creditRequests: AdminCreditRequest[] = [];
    try {
      await supabaseRequest<Array<{ fulfillment_status: string; delivery_issue_status: string }>>(
        "/rest/v1/admin_orders?select=fulfillment_status,delivery_issue_status&limit=0",
      );
      creditRequests = await supabaseRequest<AdminCreditRequest[]>(
        "/rest/v1/admin_order_credit_requests?select=*&order=created_at.desc&limit=200",
      );
    } catch (schemaError) {
      const detail = schemaError instanceof Error ? schemaError.message : "";
      if (!detail.includes("fulfillment_status") && !detail.includes("admin_order_credit_requests")) {
        throw schemaError;
      }
      workflowSchemaReady = false;
    }

    const safeOrders = orders.map((order) => ({
      ...order,
      contact_person: order.contact_person ?? "",
      fulfillment_status: order.fulfillment_status
        ?? (order.supply_status === "cancelled"
          ? "cancelled"
          : order.supply_status === "supplied"
            ? order.customer_confirmed_at ? "received" : "supplied"
            : "confirmed"),
      delivery_issue_status: order.delivery_issue_status ?? "none",
      delivery_issue_message: order.delivery_issue_message ?? "",
      delivery_issue_reported_at: order.delivery_issue_reported_at ?? null,
      delivery_issue_resolved_at: order.delivery_issue_resolved_at ?? null,
    }));
    return Response.json({ orders: safeOrders, stock, stockBalances, stockSummary, expenses, creditRequests, workflowSchemaReady });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request must come from this website." }, { status: 403 });
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;
  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return Response.json({ error: "Record details are required." }, { status: 400 });
    const type = typeof body.type === "string" ? body.type : "";

    if (type === "order") {
      const customerId = text(body, "customer_id", 64);
      let customerName = text(body, "customer_name", 180);
      let customerContactPerson = text(body, "contact_person", 180);
      let customerEmail = text(body, "customer_email", 254);
      let customerPhone = text(body, "phone", 40);
      let customerSchool = text(body, "school", 180);
      let customerLocation = text(body, "location", 180);
      const discountPercent = body.discount_percent ?? 0;
      if (!isOrderDiscountRate(discountPercent)) {
        return Response.json({ error: "Choose a valid order discount." }, { status: 400 });
      }
      if (customerId) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customerId)) {
          return Response.json({ error: "Choose a valid existing customer." }, { status: 400 });
        }
        const existingCustomers = await supabaseRequest<Array<{
          email: string | null;
          name: string;
          contact_person: string;
          phone: string;
          school: string;
          location: string;
        }>>(
          `/rest/v1/customers?id=eq.${encodeURIComponent(customerId)}&select=email,name,contact_person,phone,school,location&limit=1`,
        );
        const customer = existingCustomers[0];
        if (!customer) return Response.json({ error: "The selected customer was not found." }, { status: 404 });
        customerName ||= customer.name;
        customerContactPerson ||= customer.contact_person;
        customerEmail ||= customer.email ?? "";
        customerPhone ||= customer.phone;
        customerSchool ||= customer.school;
        customerLocation ||= customer.location;
        const duplicateEmail = await supabaseRequest<Array<{ id: string }>>(
          `/rest/v1/customers?email=eq.${encodeURIComponent(customerEmail.toLowerCase())}&select=id&limit=1`,
        );
        if (duplicateEmail.length && duplicateEmail[0].id !== customerId) {
          return Response.json({ error: "That email address already belongs to another customer." }, { status: 409 });
        }
      }
      const itemInput = Array.isArray(body.items)
        ? parseOrderItems(body.items)
        : typeof body.book_id === "string"
          ? [{ bookId: body.book_id, quantity: number(body, "quantity", 1) }]
          : [];
      const initialPaymentMethod =
        body.payment_method === "momo" || body.payment_method === "bank" || body.payment_method === "cash"
          ? body.payment_method
          : undefined;
      if (
        !customerName
        || !customerContactPerson
        || !customerEmail
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)
        || !customerPhone
        || !customerLocation
        || !itemInput.length
      ) {
        return Response.json({ error: "Customer name, contact person, valid email, phone, location, and at least one book are required." }, { status: 400 });
      }

      const created = await createCustomerOrder({
        name: customerName,
        contactPerson: customerContactPerson,
        email: customerEmail,
        phone: customerPhone,
        school: customerSchool,
        location: customerLocation,
        notes: text(body, "notes", 2000),
        items: itemInput,
        amountPaid: number(body, "amount_paid"),
        allowUnpriced: true,
        orderSource: "admin",
        existingCustomerId: customerId || undefined,
        paymentMethod: initialPaymentMethod,
        discountPercent,
      });
      const rows = await loadOrdersWithItems();
      const saved = rows.find((order) => order.id === created.id);
      if (!saved) throw new Error("The order was saved but could not be reloaded.");
      let notificationWarning: string | null = null;
      if (Number(saved.amount_paid) > 0 && customerEmail) {
        try {
          await sendPaymentConfirmationEmail({
            email: customerEmail,
            customerName,
            orderId: created.id,
            amount: Number(saved.amount_paid),
            paymentMethod: initialPaymentMethod ?? "cash",
            baseUrl: process.env.APP_BASE_URL ?? new URL(request.url).origin,
          });
        } catch (emailError) {
          console.error("Could not send initial payment receipt email:", emailError);
          notificationWarning = emailError instanceof Error ? emailError.message : "The payment receipt email could not be sent.";
        }
      }
      return Response.json({ record: saved, notificationWarning }, { status: 201 });
    }

    if (type === "payment") {
      const orderId = text(body, "order_id", 64);
      const amount = Math.round(number(body, "amount") * 100) / 100;
      const method =
        body.payment_method === "momo" || body.payment_method === "bank" || body.payment_method === "cash"
          ? body.payment_method
          : null;
      if (!orderId || amount <= 0 || !method) {
        return Response.json({ error: "Order, payment amount, and a valid payment method are required." }, { status: 400 });
      }

      const currentOrders = await supabaseRequest<Array<{
        id: string;
        customer_id: string | null;
        customer_email: string;
        customer_name: string;
        total_amount: number;
        amount_paid: number;
        pricing_status: "pending" | "confirmed";
        supply_status: "yet_to_supply" | "supplied" | "cancelled";
      }>>(`/rest/v1/admin_orders?id=eq.${encodeURIComponent(orderId)}&select=id,customer_id,customer_email,customer_name,total_amount,amount_paid,pricing_status,supply_status&limit=1`);
      const order = currentOrders[0];
      if (!order) return Response.json({ error: "Order was not found." }, { status: 404 });
      if (order.pricing_status !== "confirmed") {
        return Response.json({ error: "Confirm the order price before recording payment." }, { status: 409 });
      }
      if (order.supply_status === "cancelled") {
        return Response.json({ error: "Payments cannot be recorded for a cancelled order." }, { status: 409 });
      }

      const pendingPayments = await supabaseRequest<Array<{ amount: number }>>(
        `/rest/v1/admin_order_payments?order_id=eq.${encodeURIComponent(orderId)}&status=eq.pending&select=amount`,
      );
      const balance = calculateOrderPaymentSummary(
        Number(order.total_amount),
        Number(order.amount_paid),
        pendingPayments.map((payment) => Number(payment.amount)),
      ).balance;
      if (amount > balance + 0.001) {
        return Response.json({ error: `Payment amount exceeds the remaining balance of GHS ${balance.toFixed(2)}.` }, { status: 400 });
      }

      const payments = await supabaseRequest<OrderPayment[]>("/rest/v1/admin_order_payments?select=*", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          order_id: orderId,
          customer_id: order.customer_id,
          amount,
          payment_method: method,
          reference: text(body, "reference", 120),
          notes: text(body, "notes", 500),
          status: "confirmed",
          submitted_by: "admin",
          confirmed_at: new Date().toISOString(),
        }),
      });
      if (!payments.length) throw new Error("The payment was not saved.");
      const saved = (await loadOrdersWithItems()).find((item) => item.id === orderId);
      if (!saved) throw new Error("The payment was saved but the order could not be reloaded.");

      let notificationWarning: string | null = null;
      if (order.customer_email) {
        try {
          await sendPaymentConfirmationEmail({
            email: order.customer_email,
            customerName: order.customer_name,
            orderId,
            amount,
            paymentMethod: method,
            baseUrl: process.env.APP_BASE_URL ?? new URL(request.url).origin,
          });
        } catch (emailError) {
          console.error("Could not send payment receipt email:", emailError);
          notificationWarning = emailError instanceof Error ? emailError.message : "The payment receipt email could not be sent.";
        }
      } else {
        notificationWarning = "Payment was recorded, but this customer has no email address.";
      }

      return Response.json({ record: saved, notificationWarning }, { status: 201 });
    }

    if (type === "stock") {
      const publication = text(body, "publication", 180);
      const items = Array.isArray(body.items) ? body.items : [];
      const movementType = body.movement_type;
      if (
        !publication
        || !items.length
        || items.length > 100
        || (movementType !== "incoming" && movementType !== "adjustment")
      ) {
        return Response.json({ error: "Choose a publication and enter at least one valid stock quantity." }, { status: 400 });
      }
      const catalogue = await getCatalogueBooks();
      const booksById = new Map(catalogue.map((book) => [book.id, book]));
      const seenBookIds = new Set<string>();
      const movements: Array<Omit<StockMovement, "id" | "order_id" | "return_id" | "created_at">> = [];
      for (const item of items) {
        if (
          !isRecord(item)
          || typeof item.book_id !== "string"
          || typeof item.quantity !== "number"
          || !Number.isInteger(item.quantity)
          || Math.abs(item.quantity) > 100000
          || (movementType === "incoming" && item.quantity < 1)
          || (movementType === "adjustment" && item.quantity === 0)
        ) {
          return Response.json({ error: "Each class needs a valid whole-number quantity." }, { status: 400 });
        }
        if (seenBookIds.has(item.book_id)) {
          return Response.json({ error: "A book can only appear once in a stock entry." }, { status: 400 });
        }
        seenBookIds.add(item.book_id);
        const book = booksById.get(item.book_id);
        if (!book || book.series !== publication) {
          return Response.json({ error: "Every selected book must belong to the chosen publication." }, { status: 400 });
        }
        movements.push({
          book_id: book.id,
          book_title: book.title,
          movement_type: movementType,
          quantity: item.quantity,
          notes: text(body, "notes", 2000),
        });
      }
      const created = await supabaseRequest<StockMovement[]>("/rest/v1/stock_movements?select=*", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(movements),
      });
      const [stockBalances, stockSummary] = await Promise.all([loadStockBalances(), loadStockSummary()]);
      return Response.json({ records: created, stockBalances, stockSummary }, { status: 201 });
    }

    if (type === "expense") {
      const description = text(body, "description", 240);
      const amount = number(body, "amount");
      const amountPaid = body.amount_paid === undefined ? 0 : body.amount_paid;
      if (!description || amount <= 0) return Response.json({ error: "Description and a total amount greater than zero are required." }, { status: 400 });
      if (typeof amountPaid !== "number" || !Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > amount) {
        return Response.json({ error: "Amount paid must be between zero and the total amount." }, { status: 400 });
      }
      const status = amountPaid >= amount ? "paid" : amountPaid > 0 ? "part_paid" : "unpaid";
      const created = await supabaseRequest<AdminExpense[]>("/rest/v1/admin_expenses?select=*", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          description,
          category: text(body, "category", 80) || "General",
          amount,
          amount_paid: amountPaid,
          due_date: body.due_date || null,
          status,
          notes: text(body, "notes", 2000),
        }),
      });
      return Response.json({ record: created[0] }, { status: 201 });
    }

    return Response.json({ error: "Unknown operation type." }, { status: 400 });
  } catch (error) {
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The request is not valid JSON." }, { status: 400 });
    }
    if (
      isMissingContactPersonColumn(error)
      || (error instanceof Error && error.message.includes("create_customer_order_for_existing_customer_with_contact"))
      || (error instanceof Error && error.message.includes("create_customer_order_with_contact"))
    ) {
      return Response.json({ error: customerContactMigrationError }, { status: 503 });
    }
    return apiError(error);
  }
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request must come from this website." }, { status: 403 });
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;
  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return Response.json({ error: "Update details are required." }, { status: 400 });
    const id = typeof body.id === "string" ? body.id : "";
    const type = typeof body.type === "string" ? body.type : "";
    if (!id) return Response.json({ error: "Record ID is required." }, { status: 400 });

    if (type === "payment") {
      if (body.status !== "confirmed" && body.status !== "rejected") {
        return Response.json({ error: "Choose whether to confirm or reject this payment." }, { status: 400 });
      }
      const currentPayments = await supabaseRequest<OrderPayment[]>(
        `/rest/v1/admin_order_payments?id=eq.${encodeURIComponent(id)}&select=*&limit=1`,
      );
      const payment = currentPayments[0];
      if (!payment) return Response.json({ error: "Payment was not found." }, { status: 404 });
      if (payment.status !== "pending") {
        return Response.json({ error: "This payment has already been reviewed." }, { status: 409 });
      }
      if (body.status === "confirmed") {
        const orderStatus = await supabaseRequest<Array<{ supply_status: "yet_to_supply" | "supplied" | "cancelled" }>>(
          `/rest/v1/admin_orders?id=eq.${encodeURIComponent(payment.order_id)}&select=supply_status&limit=1`,
        );
        if (!orderStatus.length || orderStatus[0].supply_status === "cancelled") {
          return Response.json({ error: "A payment cannot be confirmed for a cancelled order." }, { status: 409 });
        }
      }

      const updatedPayments = await supabaseRequest<OrderPayment[]>(
        `/rest/v1/admin_order_payments?id=eq.${encodeURIComponent(id)}&status=eq.pending&select=*`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            status: body.status,
            confirmed_at: body.status === "confirmed" ? new Date().toISOString() : null,
          }),
        },
      );
      if (!updatedPayments.length) {
        return Response.json({ error: "This payment was already reviewed." }, { status: 409 });
      }

      let notificationWarning: string | null = null;
      if (body.status === "confirmed") {
        const orderRows = await supabaseRequest<Array<{
          id: string;
          customer_email: string;
          customer_name: string;
        }>>(
          `/rest/v1/admin_orders?id=eq.${encodeURIComponent(payment.order_id)}&select=id,customer_email,customer_name&limit=1`,
        );
        const order = orderRows[0];
        if (order?.customer_email) {
          try {
            await sendPaymentConfirmationEmail({
              email: order.customer_email,
              customerName: order.customer_name,
              orderId: order.id,
              amount: Number(payment.amount),
              paymentMethod: payment.payment_method,
              baseUrl: process.env.APP_BASE_URL ?? new URL(request.url).origin,
            });
          } catch (emailError) {
            console.error("Could not send payment receipt email:", emailError);
            notificationWarning = emailError instanceof Error ? emailError.message : "The payment receipt email could not be sent.";
          }
        } else {
          notificationWarning = "Payment was confirmed, but this customer has no email address.";
        }
      }

      const saved = (await loadOrdersWithItems()).find((order) => order.id === payment.order_id);
      return Response.json({
        record: saved ?? updatedPayments[0],
        notificationWarning,
      });
    }

    if (type === "return") {
      if (body.status !== "received" && body.status !== "rejected") {
        return Response.json({ error: "Choose whether to confirm receipt or reject this return." }, { status: 400 });
      }
      const updatedReturns = await supabaseRequest<OrderReturn[]>(
        `/rest/v1/admin_order_returns?id=eq.${encodeURIComponent(id)}&status=eq.requested&select=*`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            status: body.status,
            received_at: body.status === "received" ? new Date().toISOString() : null,
          }),
        },
      );
      if (!updatedReturns.length) {
        return Response.json({ error: "Return was not found or has already been reviewed." }, { status: 409 });
      }
      const saved = (await loadOrdersWithItems()).find((order) => order.id === updatedReturns[0].order_id);
      const stockRefresh = body.status === "received"
        ? await loadStockBalancesAfterOrderUpdate()
        : { stockBalances: undefined, stockSummary: undefined, warning: null };
      return Response.json({
        record: saved ?? updatedReturns[0],
        stockBalances: stockRefresh.stockBalances,
        stockSummary: stockRefresh.stockSummary,
        notificationWarning: stockRefresh.warning,
      });
    }

    if (type === "order-quantities") {
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length || items.length > 25) {
        return Response.json({ error: "At least one book line is required." }, { status: 400 });
      }

      const quantityItems = items.map((item) => {
        if (!isRecord(item) || typeof item.id !== "string" || typeof item.quantity !== "number") {
          throw new OrderValidationError("Each book needs a valid quantity.");
        }
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) {
          throw new OrderValidationError("Each book quantity must be between 1 and 1,000.");
        }
        const hasUnitPrice = Object.prototype.hasOwnProperty.call(item, "unit_price");
        const unitPrice = item.unit_price;
        if (hasUnitPrice && (typeof unitPrice !== "number" || !Number.isFinite(unitPrice) || unitPrice < 0)) {
          throw new OrderValidationError("Each entered unit price must be a valid amount.");
        }
        return {
          id: item.id,
          quantity: item.quantity,
          ...(hasUnitPrice ? { unit_price: Number(unitPrice) } : {}),
        };
      });

      const orders = await supabaseRequest<Array<{
        customer_id: string | null;
        supply_status: "yet_to_supply" | "supplied" | "cancelled";
        notes: string;
        pricing_status: "pending" | "confirmed";
      }>>(
        `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=customer_id,supply_status,notes,pricing_status&limit=1`,
      );
      const order = orders[0];
      if (!order) return Response.json({ error: "Order was not found." }, { status: 404 });
      if (!order.customer_id) return Response.json({ error: "This order is not linked to a customer." }, { status: 409 });
      if (order.supply_status !== "yet_to_supply") {
        return Response.json({ error: "Quantities can only be changed before the order is supplied or cancelled." }, { status: 409 });
      }
      if (order.pricing_status === "confirmed" && quantityItems.some((item) => item.unit_price !== undefined)) {
        return Response.json({ error: "Unit prices can only be entered while pricing is pending." }, { status: 409 });
      }

      const existingItems = await supabaseRequest<OrderItem[]>(
        `/rest/v1/admin_order_items?order_id=eq.${encodeURIComponent(id)}&select=*`,
      );
      if (quantityItems.length !== existingItems.length) {
        return Response.json({ error: "Include every book line when updating quantities." }, { status: 400 });
      }
      const replacementItems = quantityItems.map((line) => {
        const existing = existingItems.find((item) => item.id === line.id);
        if (!existing) throw new OrderValidationError("One or more book lines no longer belong to this order.");
        return {
          book_id: existing.book_id,
          book_title: existing.book_title,
          quantity: line.quantity,
          unit_price: line.unit_price ?? Number(existing.unit_price),
          discount_percent: Number(existing.discount_percent),
        };
      });

      await supabaseRequest<boolean>("/rest/v1/rpc/replace_customer_order_items", {
        method: "POST",
        body: JSON.stringify({
          p_order_id: id,
          p_customer_id: order.customer_id,
          p_items: replacementItems,
          p_notes: order.notes,
          p_price_pending: order.pricing_status === "pending",
        }),
      });
      const saved = (await loadOrdersWithItems()).find((item) => item.id === id);
      if (!saved) throw new Error("Quantities were updated but the order could not be reloaded.");
      return Response.json({ record: saved });
    }

    if (type === "itemize-request") {
      const requestItems = parseOrderItems(body.items);
      if (!requestItems.length || requestItems.length > 25) {
        return Response.json({ error: "Choose between 1 and 25 book lines." }, { status: 400 });
      }

      const currentOrders = await supabaseRequest<Array<{
        request_type: "catalogue" | "typed";
        pricing_status: "pending" | "confirmed";
        supply_status: "yet_to_supply" | "supplied" | "cancelled";
      }>>(
        `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=request_type,pricing_status,supply_status&limit=1`,
      );
      const current = currentOrders[0];
      if (!current) return Response.json({ error: "Order was not found." }, { status: 404 });
      if (current.request_type !== "typed" || current.pricing_status !== "pending" || current.supply_status !== "yet_to_supply") {
        return Response.json({ error: "This request is not awaiting itemization." }, { status: 409 });
      }

      const catalogue = await getCatalogueBooks();
      const booksById = new Map(catalogue.map((book) => [book.id, book]));
      const items = requestItems.map((item) => {
        const book = booksById.get(item.bookId);
        if (!book) throw new OrderValidationError("One or more selected books are no longer available.");
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) {
          throw new OrderValidationError("Each book quantity must be between 1 and 1,000.");
        }
        return {
          book_id: book.id,
          book_title: book.title,
          quantity: item.quantity,
          unit_price: book.price ?? 0,
          discount_percent: 0,
        };
      });

      await supabaseRequest<boolean>("/rest/v1/rpc/admin_itemize_customer_text_request", {
        method: "POST",
        body: JSON.stringify({ p_order_id: id, p_items: items }),
      });
      const saved = (await loadOrdersWithItems()).find((order) => order.id === id);
      if (!saved) throw new Error("The request was itemized but could not be reloaded.");
      return Response.json({ record: saved });
    }

    if (type === "order-pricing") {
      const items = Array.isArray(body.items) ? body.items : [];
      const discountPercent = body.discount_percent;
      const customerIsAgent = body.customer_is_agent;
      if (!isOrderDiscountRate(discountPercent)) {
        return Response.json({ error: "Choose a valid order discount." }, { status: 400 });
      }
      if (typeof customerIsAgent !== "boolean") {
        return Response.json({ error: "Set whether this customer is an agent." }, { status: 400 });
      }
      if (!items.length || items.length > 25) {
        return Response.json({ error: "Pricing is required for every order line." }, { status: 400 });
      }
      const pricingItems = items.map((item) => {
        if (!isRecord(item) || typeof item.id !== "string" || typeof item.unit_price !== "number" || !Number.isFinite(item.unit_price) || item.unit_price < 0) {
          throw new OrderValidationError("Each book needs a valid price.");
        }
        return {
          id: item.id,
          unit_price: Math.round(item.unit_price * 100) / 100,
          discount_percent: discountPercent,
        };
      });
      const orders = await supabaseRequest<Array<{
        pricing_status: "pending" | "confirmed";
        discount_percent: number;
      }>>(
        `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=pricing_status,discount_percent&limit=1`,
      );
      if (!orders.length) return Response.json({ error: "Order was not found." }, { status: 404 });
      if (orders[0].pricing_status !== "pending") {
        return Response.json({ error: "This order does not have pending prices." }, { status: 409 });
      }
      await supabaseRequest<boolean>("/rest/v1/rpc/finalize_customer_order_pricing_with_agent", {
        method: "POST",
        body: JSON.stringify({
          p_order_id: id,
          p_items: pricingItems,
          p_customer_is_agent: customerIsAgent,
        }),
      });
      const saved = (await loadOrdersWithItems()).find((order) => order.id === id);
      if (!saved) throw new Error("Prices were saved but the order could not be reloaded.");
      const previousDiscount = Number(orders[0].discount_percent);
      const shouldNotify = discountPercent > 0 || previousDiscount > 0;
      const notificationWarning = shouldNotify
        ? await notifyCustomerOfOrderDiscount(saved, discountPercent, process.env.APP_BASE_URL ?? new URL(request.url).origin)
        : null;
      return Response.json({
        record: saved,
        notificationWarning,
        notificationSent: shouldNotify && !notificationWarning,
      });
    }

    if (type === "order-discount") {
      const discountPercent = body.discount_percent;
      const customerIsAgent = body.customer_is_agent;
      if (!isOrderDiscountRate(discountPercent)) {
        return Response.json({ error: "Choose a valid order discount." }, { status: 400 });
      }
      if (typeof customerIsAgent !== "boolean") {
        return Response.json({ error: "Set whether this customer is an agent." }, { status: 400 });
      }
      const orders = await supabaseRequest<Array<{
        pricing_status: "pending" | "confirmed";
        supply_status: "yet_to_supply" | "supplied" | "cancelled";
        discount_percent: number;
      }>>(
        `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=pricing_status,supply_status,discount_percent&limit=1`,
      );
      const order = orders[0];
      if (!order) return Response.json({ error: "Order was not found." }, { status: 404 });
      if (order.pricing_status !== "confirmed") {
        return Response.json({ error: "Confirm the book prices before applying a discount." }, { status: 409 });
      }
      if (order.supply_status !== "yet_to_supply") {
        return Response.json({ error: "A discount can only be applied before the order is supplied or cancelled." }, { status: 409 });
      }
      const pendingPayments = await supabaseRequest<Array<{ id: string }>>(
        `/rest/v1/admin_order_payments?order_id=eq.${encodeURIComponent(id)}&status=eq.pending&select=id&limit=1`,
      );
      if (pendingPayments.length) {
        return Response.json({ error: "Review pending payments before applying a discount." }, { status: 409 });
      }

      await supabaseRequest<boolean>("/rest/v1/rpc/apply_customer_order_discount_with_agent", {
        method: "POST",
        body: JSON.stringify({
          p_order_id: id,
          p_discount_percent: discountPercent,
          p_customer_is_agent: customerIsAgent,
        }),
      });
      const saved = (await loadOrdersWithItems()).find((order) => order.id === id);
      if (!saved) throw new Error("The discount was applied but the order could not be reloaded.");
      const previousDiscount = Number(order.discount_percent);
      const shouldNotify = discountPercent !== previousDiscount && (discountPercent > 0 || previousDiscount > 0);
      const notificationWarning = shouldNotify
        ? await notifyCustomerOfOrderDiscount(saved, discountPercent, process.env.APP_BASE_URL ?? new URL(request.url).origin)
        : null;
      return Response.json({
        record: saved,
        notificationWarning,
        notificationSent: shouldNotify && !notificationWarning,
      });
    }

    if (type === "order" || type === "resend-confirmation") {
      const currentRows = await supabaseRequest<AdminOrder[]>(
        `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=*&limit=1`,
      );
      const current = currentRows[0];
      if (!current) return Response.json({ error: "Order was not found." }, { status: 404 });

      if (
        typeof current.fulfillment_status !== "string"
        && (type === "resend-confirmation" || body.supply_status === "supplied" || "fulfillment_status" in body || "delivery_issue_status" in body)
      ) {
        return Response.json({
          error: "Apply 20261209100000_delivery_confirmation_payment_gate.sql before updating fulfillment or delivery confirmation.",
        }, { status: 503 });
      }

      const updates: Record<string, unknown> = {};
      if (type === "order" && (body.fulfillment_status === "confirmed" || body.fulfillment_status === "preparing")) {
        const nextStatus = body.fulfillment_status;
        if (current.pricing_status !== "confirmed") {
          return Response.json({ error: "Confirm the order price before moving it through fulfillment." }, { status: 409 });
        }
        const validTransition =
          (current.fulfillment_status === "new" && nextStatus === "confirmed")
          || (current.fulfillment_status === "confirmed" && nextStatus === "preparing");
        if (!validTransition) {
          return Response.json({ error: "Move orders from New to Confirmed, then to Preparing." }, { status: 409 });
        }
        updates.fulfillment_status = nextStatus;
      }
      if (type === "order" && body.delivery_issue_status === "resolved") {
        if (current.delivery_issue_status !== "open") {
          return Response.json({ error: "There is no open delivery issue to resolve." }, { status: 409 });
        }
        updates.delivery_issue_status = "resolved";
        updates.delivery_issue_resolved_at = new Date().toISOString();
      }
      if (type === "order" && ["yet_to_supply", "supplied", "cancelled"].includes(String(body.supply_status))) {
        updates.supply_status = body.supply_status;
      }
      if (type === "order" && !("supply_status" in updates) && !("fulfillment_status" in updates) && !("delivery_issue_status" in updates)) {
        return Response.json({ error: "No valid order update was supplied." }, { status: 400 });
      }

      const transitioningToSupplied =
        type === "order" &&
        body.supply_status === "supplied" &&
        current.supply_status !== "supplied";
      const shouldSendConfirmation = transitioningToSupplied || type === "resend-confirmation";

      if (shouldSendConfirmation) {
        if (current.delivery_issue_status === "open") {
          return Response.json({ error: "Resolve the delivery issue before sending a receipt confirmation." }, { status: 409 });
        }
        if (current.pricing_status !== "confirmed") {
          return Response.json({ error: "Confirm all book prices before marking this order supplied." }, { status: 409 });
        }
        if (current.supply_status !== "supplied" && !transitioningToSupplied) {
          return Response.json({ error: "Mark the order as supplied before requesting customer confirmation." }, { status: 400 });
        }
        const { token, tokenHash } = createReceiptConfirmationToken();
        updates.receipt_confirmation_token_hash = tokenHash;
        updates.receipt_confirmation_sent_at = null;
        updates.customer_confirmed_at = null;
        if (transitioningToSupplied) updates.supplied_at = new Date().toISOString();
        if (type === "order") updates.supply_status = "supplied";

        const changed = await supabaseRequest<AdminOrder[]>(
          `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=*`,
          { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(updates) },
        );
        if (!changed.length) return Response.json({ error: "Order was not found." }, { status: 404 });
        const stockRefresh = transitioningToSupplied
          ? await loadStockBalancesAfterOrderUpdate()
          : { stockBalances: undefined, stockSummary: undefined, warning: null };

        let notificationWarning: string | null = null;
        if (!current.customer_email) {
          notificationWarning = "Order marked supplied, but this customer has no email address.";
        } else {
          try {
            await sendReceiptConfirmationEmail({
              email: current.customer_email,
              customerName: current.customer_name,
              orderId: current.id,
              baseUrl: process.env.APP_BASE_URL ?? new URL(request.url).origin,
              token,
            });
            const sent = await supabaseRequest<AdminOrder[]>(
              `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=*`,
              {
                method: "PATCH",
                headers: { Prefer: "return=representation" },
                body: JSON.stringify({ receipt_confirmation_sent_at: new Date().toISOString() }),
              },
            );
            const record = await loadOrderWithItems(id);
            return Response.json({
              record: record ?? sent[0] ?? changed[0],
              notificationWarning: stockRefresh.warning,
              stockBalances: stockRefresh.stockBalances,
              stockSummary: stockRefresh.stockSummary,
            });
          } catch (emailError) {
            console.error("Could not send receipt confirmation email:", emailError);
            notificationWarning = emailError instanceof Error ? emailError.message : "The confirmation email could not be sent.";
          }
        }
        const record = await loadOrderWithItems(id);
        return Response.json({
          record: record ?? changed[0],
          notificationWarning: [notificationWarning, stockRefresh.warning].filter(Boolean).join(" ") || null,
          stockBalances: stockRefresh.stockBalances,
          stockSummary: stockRefresh.stockSummary,
        });
      }

      if (body.supply_status === "yet_to_supply" || body.supply_status === "cancelled") {
        updates.receipt_confirmation_token_hash = null;
        updates.receipt_confirmation_sent_at = null;
        updates.supplied_at = null;
      }

      const updated = await supabaseRequest<AdminOrder[]>(
        `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&select=*`,
        { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(updates) },
      );
      if (!updated.length) return Response.json({ error: "Order was not found." }, { status: 404 });
      const record = await loadOrderWithItems(id);
      const stockRefresh = await loadStockBalancesAfterOrderUpdate();
      return Response.json({
        record: record ?? updated[0],
        notificationWarning: stockRefresh.warning,
        stockBalances: stockRefresh.stockBalances,
        stockSummary: stockRefresh.stockSummary,
      });
    }

    if (type === "expense") {
      const amount = typeof body.amount === "number" ? body.amount : undefined;
      const amountPaid = typeof body.amount_paid === "number" ? body.amount_paid : undefined;
      if (amount === undefined && amountPaid === undefined) return Response.json({ error: "No expense update was supplied." }, { status: 400 });
      const currentRows = await supabaseRequest<AdminExpense[]>(`/rest/v1/admin_expenses?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
      if (!currentRows.length) return Response.json({ error: "Expense was not found." }, { status: 404 });
      const current = currentRows[0];
      const nextAmount = amount ?? current.amount;
      const nextPaid = amountPaid ?? current.amount_paid;
      if (!Number.isFinite(nextAmount) || nextAmount <= 0 || !Number.isFinite(nextPaid) || nextPaid < 0 || nextPaid > nextAmount) {
        return Response.json({ error: "Amount paid must be between zero and the total amount." }, { status: 400 });
      }
      const updates = {
        amount: nextAmount,
        amount_paid: nextPaid,
        status: nextPaid >= nextAmount ? "paid" : nextPaid > 0 ? "part_paid" : "unpaid",
      };
      const updated = await supabaseRequest<AdminExpense[]>(`/rest/v1/admin_expenses?id=eq.${encodeURIComponent(id)}&select=*`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(updates),
      });
      return Response.json({ record: updated[0] });
    }
    return Response.json({ error: "Unknown operation type." }, { status: 400 });
  } catch (error) {
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return Response.json({ error: "The request is not valid JSON." }, { status: 400 });
    }
    if (error instanceof Error && error.message.includes("Insufficient stock for")) {
      return Response.json({
        error: "This order cannot be marked supplied because there is not enough stock for one or more books. Record or adjust stock, then try again.",
      }, { status: 409 });
    }
    return apiError(error);
  }
}
