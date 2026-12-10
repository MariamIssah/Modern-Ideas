import { notFound, redirect } from "next/navigation";
import { OrderDocuments } from "../../../../admin/orders/[id]/OrderDocuments";
import { getAuthenticatedCustomerId } from "../../../../lib/customer-auth";
import { isMissingContactPersonColumn } from "../../../../lib/customer-contact";
import { supabaseRequest } from "../../../../lib/supabase";

type OrderDocument = {
  id: string;
  order_source: "customer" | "admin" | "legacy";
  customer_name: string;
  contact_person: string;
  customer_email: string;
  phone: string;
  school: string;
  location: string;
  notes: string;
  created_at: string;
  total_amount: number;
  amount_paid: number;
  request_type: "catalogue" | "typed";
  pricing_status: "pending" | "confirmed";
};

type OrderItem = {
  id: string;
  book_title: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  line_total: number;
};

type OrderPayment = {
  id: string;
  amount: number;
  payment_method: "momo" | "bank" | "cash" | "legacy";
  reference: string;
  status: "pending" | "confirmed" | "rejected";
  created_at: string;
};

export default async function CustomerOrderDocumentPage({ params }: PageProps<"/orders/account/orders/[id]">) {
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) redirect("/orders/account");

  const { id } = await params;
  let orders: OrderDocument[];
  try {
    orders = await supabaseRequest<OrderDocument[]>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&customer_id=eq.${encodeURIComponent(customerId)}&select=id,order_source,customer_name,contact_person,customer_email,phone,school,location,notes,created_at,total_amount,amount_paid,request_type,pricing_status&limit=1`,
    );
  } catch (error) {
    if (!isMissingContactPersonColumn(error)) throw error;
    orders = await supabaseRequest<OrderDocument[]>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(id)}&customer_id=eq.${encodeURIComponent(customerId)}&select=id,order_source,customer_name,customer_email,phone,school,location,notes,created_at,total_amount,amount_paid,request_type,pricing_status&limit=1`,
    );
  }
  const order = orders[0] ? { ...orders[0], contact_person: orders[0].contact_person ?? "" } : undefined;
  if (!order) notFound();
  if (order.request_type === "typed") redirect("/orders/account");

  const [items, payments] = await Promise.all([
    supabaseRequest<OrderItem[]>(
      `/rest/v1/admin_order_items?order_id=eq.${encodeURIComponent(id)}&select=id,book_title,quantity,unit_price,discount_percent,line_total&order=created_at.asc`,
    ),
    supabaseRequest<OrderPayment[]>(
      `/rest/v1/admin_order_payments?order_id=eq.${encodeURIComponent(id)}&select=id,amount,payment_method,reference,status,created_at&order=created_at.desc`,
    ),
  ]);
  return <OrderDocuments order={{ ...order, items, payments }} backHref="/orders/account" />;
}
