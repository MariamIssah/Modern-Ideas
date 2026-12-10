import { getCatalogueBooks } from "../../lib/supabase";
import { CustomerAccount } from "./CustomerAccount";

export default async function CustomerAccountPage() {
  const books = await getCatalogueBooks();
  return <CustomerAccount books={books} />;
}
