import { OrderAccess } from "./OrderAccess";

export default async function CustomerAccessPage({ params }: PageProps<"/orders/access/[token]">) {
  const { token } = await params;
  return <OrderAccess token={token} />;
}
