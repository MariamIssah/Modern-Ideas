import { getCatalogueBooks } from "../lib/supabase";
import { OrderForm } from "./OrderForm";

export default async function OrdersPage() {
  const books = await getCatalogueBooks();

  return (
    <main className="page-shell">
      <div className="page-intro">
        <p className="eyebrow">Online order</p>
        <h2>Place school book orders</h2>
        <p>Choose a publication, subject, and class to find books. All classes are listed; available books depend on the publication and subject. If a price is not listed, you can still submit a request and our team will confirm the price.</p>
      </div>
      <OrderForm books={books} />
    </main>
  );
}
