import { notFound, redirect } from "next/navigation";
import { ReturnDocument } from "../../../../components/ReturnDocument";
import { getAuthenticatedCustomerId } from "../../../../lib/customer-auth";
import { supabaseRequest } from "../../../../lib/supabase";

type ReturnRecord = {
  id: string;
  order_id: string;
  reason: string;
  status: "requested" | "received" | "rejected";
  credit_amount: number;
  created_at: string;
};

type OrderCustomer = {
  customer_name: string;
  customer_email: string;
};

type ReturnItem = {
  id: string;
  book_title: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

export default async function CustomerReturnDocumentPage({ params }: PageProps<"/orders/account/returns/[id]">) {
  const customerId = await getAuthenticatedCustomerId();
  if (!customerId) redirect("/orders/account");

  const { id } = await params;
  const returns = await supabaseRequest<ReturnRecord[]>(
    `/rest/v1/admin_order_returns?id=eq.${encodeURIComponent(id)}&customer_id=eq.${encodeURIComponent(customerId)}&select=id,order_id,reason,status,credit_amount,created_at&limit=1`,
  );
  const record = returns[0];
  if (!record) notFound();

  const [orders, items] = await Promise.all([
    supabaseRequest<OrderCustomer[]>(
      `/rest/v1/admin_orders?id=eq.${encodeURIComponent(record.order_id)}&customer_id=eq.${encodeURIComponent(customerId)}&select=customer_name,customer_email&limit=1`,
    ),
    supabaseRequest<ReturnItem[]>(
      `/rest/v1/admin_order_return_items?return_id=eq.${encodeURIComponent(id)}&select=id,book_title,quantity,unit_price,line_total`,
    ),
  ]);
  if (!orders.length) notFound();
  return <ReturnDocument record={{ ...record, ...orders[0], items }} backHref="/orders/account" />;
}
