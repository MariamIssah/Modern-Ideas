import type { Metadata } from "next";
import { OrderConfirmation } from "./OrderConfirmation";
import { hashReceiptConfirmationToken } from "../../../lib/order-notifications";
import { supabaseRequest } from "../../../lib/supabase";

type ConfirmationOrder = {
  id: string;
  customer_name: string;
};

export const metadata: Metadata = {
  title: "Confirm order receipt | Modern Ideas Enterprise",
  robots: { index: false, follow: false },
};

export default async function OrderConfirmationPage({ params }: PageProps<"/orders/confirm/[token]">) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
    return <main className="page-shell"><p className="panel">This confirmation link is invalid or has expired.</p></main>;
  }

  const tokenHash = hashReceiptConfirmationToken(token);
  const orders = await supabaseRequest<ConfirmationOrder[]>(
    `/rest/v1/admin_orders?receipt_confirmation_token_hash=eq.${tokenHash}&supply_status=eq.supplied&select=id,customer_name&limit=1`,
  );
  const order = orders[0];
  if (!order) {
    return <main className="page-shell"><p className="panel">This confirmation link is invalid, expired, or has already been used.</p></main>;
  }

  return <OrderConfirmation token={token} orderId={order.id} customerName={order.customer_name} />;
}
