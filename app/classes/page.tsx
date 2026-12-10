import Link from "next/link";
import { levels as initialLevels } from "../data/catalog";
import { getCatalogueBooks } from "../lib/supabase";

export default async function ClassesPage() {
  const books = await getCatalogueBooks();
  const levels = Array.from(new Set([
    ...initialLevels,
    ...books.map((book) => book.level),
  ]));

  return (
    <main className="page-shell">
      <div className="page-intro">
        <p className="eyebrow">Browse by class</p>
        <h2>Find books by school level</h2>
        <p>Choose the class or level and discover the series and subjects available for that group.</p>
      </div>

      <div className="level-page-grid">
        {levels.map((level) => {
          const levelBooks = books.filter((book) => book.level === level);
          if (!levelBooks.length) return null;

          return (
            <article key={level} className="feature-card class-level-card">
              <div className="feature-card__header">
                <div>
                  <p className="mini-label">Class</p>
                  <h3 className="class-level-card__title">{level}</h3>
                </div>
                <Link href={`/classes/${encodeURIComponent(level)}`} className="inline-link">
                  View level
                </Link>
              </div>

              <div className="mini-tag-list">
                {Array.from(new Set(levelBooks.map((book) => book.series))).map((series) => (
                  <span key={`${level}-${series}`} className="mini-tag">{series}</span>
                ))}
              </div>

              <ul className="simple-list class-book-list">
                {levelBooks.map((book) => (
                  <li key={book.id}>
                    <span className="class-book-list__details">
                      <span className="class-book-list__subject">{book.subject}</span>
                      <span className="class-book-list__title">
                        {book.title.startsWith(`${book.subject} - `)
                          ? book.title.slice(book.subject.length + 3)
                          : book.title}
                      </span>
                    </span>
                    <strong>{book.price === null ? "Price on request" : `GHS ${book.price}`}</strong>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </main>
  );
}
