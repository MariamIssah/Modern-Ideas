import { getAuthenticatedCustomerId } from "../../../lib/customer-auth";
import { apiError } from "../../../lib/admin-api";
import { supabaseRequest } from "../../../lib/supabase";

type Customer = {
  id: string;
  email: string;
  name: string;
  phone: string;
  school: string;
  location: string;
};

type CustomerOrder = {
  id: string;
  customer_id: string;
  customer_email: string;
  customer_name: string;
  contact_person: string;
  school: string;
  phone: string;
  location: string;
  book_title: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  amount_paid: number;
  order_source: "customer" | "admin" | "legacy";
  request_type: "catalogue" | "typed";
  supply_status: "yet_to_supply" | "supplied" | "cancelled";
  fulfillment_status: "new" | "confirmed" | "preparing" | "supplied" | "received" | "cancelled";
  pricing_status: "pending" | "confirmed";
  customer_confirmed_at: string | null;
  delivery_issue_status: "none" | "open" | "resolved";
  delivery_issue_message: string;
  delivery_issue_reported_at: string | null;
  delivery_issue_resolved_at: string | null;
  created_at: string;
  notes: string;
};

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

type Payment = {
  id: string;
  order_id: string;
  amount: number;
  payment_method: "momo" | "bank" | "cash" | "legacy";
  reference: string;
  notes: string;
  status: "pending" | "confirmed" | "rejected";
  confirmed_at: string | null;
  created_at: string;
};

type ReturnRecord = {
  id: string;
  order_id: string;
  reason: string;
  status: "requested" | "received" | "rejected";
  credit_amount: number;
  created_at: string;
  received_at: string | null;
};

type ReturnItem = {
  id: string;
  return_id: string;
  order_item_id: string;
  book_title: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type CreditRequest = {
  id: string;
  order_id: string;
  amount: number;
  notes: string;
  status: "requested" | "approved" | "rejected";
  reviewed_at: string | null;
  created_at: string;
};

function isWorkflowMigrationError(error: unknown) {
  const detail = error instanceof Error ? error.message : "";
  return detail.includes("fulfillment_status")
    || detail.includes("delivery_issue_status")
    || detail.includes("admin_order_credit_requests")
    || detail.includes("contact_person");
}

export async function GET() {
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) return Response.json({ error: "Sign in to view your orders." }, { status: 401 });

  try {
    const customers = await supabaseRequest<Customer[]>(
      `/rest/v1/customers?id=eq.${encodeURIComponent(customerId)}&select=id,email,name,phone,school,location&limit=1`,
    );
    let workflowSchemaReady = true;
    let orders: CustomerOrder[];
    try {
      orders = await supabaseRequest<CustomerOrder[]>(
        `/rest/v1/admin_orders?customer_id=eq.${encodeURIComponent(customerId)}&select=id,customer_id,customer_email,customer_name,contact_person,school,phone,location,book_title,quantity,unit_price,total_amount,amount_paid,order_source,request_type,supply_status,fulfillment_status,pricing_status,customer_confirmed_at,delivery_issue_status,delivery_issue_message,delivery_issue_reported_at,delivery_issue_resolved_at,created_at,notes&order=created_at.desc`,
      );
    } catch (schemaError) {
      if (!isWorkflowMigrationError(schemaError)) throw schemaError;
      workflowSchemaReady = false;
      orders = await supabaseRequest<CustomerOrder[]>(
        `/rest/v1/admin_orders?customer_id=eq.${encodeURIComponent(customerId)}&select=id,customer_id,customer_email,customer_name,school,phone,location,book_title,quantity,unit_price,total_amount,amount_paid,order_source,request_type,supply_status,pricing_status,customer_confirmed_at,created_at,notes&order=created_at.desc`,
      );
    }
    if (!customers.length) return Response.json({ error: "Customer profile was not found." }, { status: 404 });

    let items: OrderItem[] = [];
    let payments: Payment[] = [];
    let returns: ReturnRecord[] = [];
    let returnItems: ReturnItem[] = [];
    let creditRequests: CreditRequest[] = [];
    if (orders.length) {
      const ids = orders.map((order) => order.id).join(",");
      [items, payments, returns] = await Promise.all([
        supabaseRequest<OrderItem[]>(
          `/rest/v1/admin_order_items?order_id=in.(${ids})&select=id,order_id,book_id,book_title,quantity,unit_price,discount_percent,line_total&order=created_at.asc`,
        ),
        supabaseRequest<Payment[]>(
          `/rest/v1/admin_order_payments?order_id=in.(${ids})&select=id,order_id,amount,payment_method,reference,notes,status,confirmed_at,created_at&order=created_at.desc`,
        ),
        supabaseRequest<ReturnRecord[]>(
          `/rest/v1/admin_order_returns?customer_id=eq.${encodeURIComponent(customerId)}&order_id=in.(${ids})&select=id,order_id,reason,status,credit_amount,created_at,received_at&order=created_at.desc`,
        ),
      ]);
      if (returns.length) {
        const returnIds = returns.map((record) => record.id).join(",");
        returnItems = await supabaseRequest<ReturnItem[]>(
          `/rest/v1/admin_order_return_items?return_id=in.(${returnIds})&select=id,return_id,order_item_id,book_title,quantity,unit_price,line_total`,
        );
      }
    }
    try {
      creditRequests = await supabaseRequest<CreditRequest[]>(
        `/rest/v1/admin_order_credit_requests?customer_id=eq.${encodeURIComponent(customerId)}&select=id,order_id,amount,notes,status,reviewed_at,created_at&order=created_at.desc`,
      );
    } catch (schemaError) {
      if (!isWorkflowMigrationError(schemaError)) throw schemaError;
      workflowSchemaReady = false;
    }

    const ordersWithDetails = orders.map((order) => ({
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
      items: items.filter((item) => item.order_id === order.id),
      payments: payments.filter((payment) => payment.order_id === order.id),
      creditRequests: creditRequests.filter((request) => request.order_id === order.id),
      returns: returns
        .filter((record) => record.order_id === order.id)
        .map((record) => ({
          ...record,
          items: returnItems.filter((item) => item.return_id === record.id),
        })),
    }));

    return Response.json({
      customer: customers[0],
      orders: ordersWithDetails,
      workflowSchemaReady,
      paymentInstructions: {
        momo: process.env.PAYMENT_MOBILE_MONEY_INSTRUCTIONS ?? "",
        bank: "GCB Bank — Johnson Afuugu Azure: 4011011176610\nGTBank — Modern Ideas Enterprise: 3401001051278",
        cash: process.env.PAYMENT_CASH_INSTRUCTIONS ?? "Please contact us to arrange cash payment.",
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
