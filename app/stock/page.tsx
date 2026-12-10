import { getCatalogueBooks } from "../lib/supabase";
import { BookCatalogue } from "./BookCatalogue";

export default async function StockPage() {
  const books = await getCatalogueBooks();
  const pricedBooks = books.filter((book) => book.price !== null).length;
  const publicationCount = new Set(books.map((book) => book.series)).size;

  return (
    <main className="page-shell">
      <div className="page-intro">
        <p className="eyebrow">Book catalogue</p>
        <h2>Books, subjects and prices</h2>
        <p>Search by book title or filter by publication. Expand a publication to browse its subjects, classes and prices.</p>
      </div>

      <div className="stock-summary">
        <div className="summary-card">
          <span>Books listed</span>
          <strong>{books.length}</strong>
        </div>
        <div className="summary-card">
          <span>Publications</span>
          <strong>{publicationCount}</strong>
        </div>
        <div className="summary-card">
          <span>Price on request</span>
          <strong>{books.length - pricedBooks}</strong>
        </div>
      </div>

      <p className="catalog-note">Stock quantities were not included with the supplied book covers.</p>
      <BookCatalogue books={books} />
    </main>
  );
}
