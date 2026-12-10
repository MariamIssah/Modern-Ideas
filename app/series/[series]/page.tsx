import Link from "next/link";
import Image from "next/image";
import { levelOrder } from "../../data/catalog";
import { getCatalogueBooks } from "../../lib/supabase";

const levelRank = (level: string) => {
  const index = levelOrder.indexOf(level);
  return index < 0 ? levelOrder.length : index;
};

export default async function SeriesDetailPage({ params }: PageProps<"/series/[series]">) {
  const { series: encodedSeries } = await params;
  const series = decodeURIComponent(encodedSeries);
  const books = await getCatalogueBooks();
  const seriesBooks = books
    .filter((book) => book.series === series)
    .sort((left, right) => levelRank(left.level) - levelRank(right.level));
  const subjects = Array.from(new Set(seriesBooks.map((book) => book.subject)));
  const levels = Array.from(new Set(seriesBooks.map((book) => book.level)));

  return (
    <main className="page-shell">
      <div className="page-intro">
        <p className="eyebrow">Series detail</p>
        <h2>{series}</h2>
        <p>
          {seriesBooks.length} {seriesBooks.length === 1 ? "book" : "books"} across {subjects.length}{" "}
          {subjects.length === 1 ? "subject" : "subjects"} and {levels.length}{" "}
          {levels.length === 1 ? "class or level" : "classes and levels"}. Every available title is shown below.
        </p>
      </div>

      <div className="breadcrumbs">
        <Link href="/">Home</Link>
        <span>/</span>
        <Link href="/series">Series</Link>
        <span>/</span>
        <span>{series}</span>
      </div>

      {seriesBooks.length > 0 ? (
        <div className="book-grid book-grid--detail">
          {seriesBooks.map((book) => (
          <article key={book.id} className="book-card">
            <div className={`cover-art${book.image ? "" : " cover-art--no-image"}`}>
              {book.image ? (
                <Image src={book.image} alt={`${book.title} cover`} fill sizes="(max-width: 700px) 100vw, 33vw" className="book-cover-image" unoptimized />
              ) : (
                <div className="book-cover-placeholder">Cover image unavailable</div>
              )}
              <span className="cover-badge">{book.series}</span>
              <span className="cover-subject">{book.subject} · {book.level}</span>
              <h5>{book.title}</h5>
            </div>

            <div className="book-body">
              <div className="book-topline">
                <span>{book.subject}</span>
                <span>{book.level}</span>
              </div>

              <div className="book-foot">
                <strong>{book.price === null ? "Price on request" : `GHS ${book.price}`}</strong>
                <Link href="/orders" className="inline-button">
                  Order this book
                </Link>
              </div>
            </div>
          </article>
          ))}
        </div>
      ) : (
        <section className="panel">
          <h3>No books have been listed for this series yet</h3>
          <p>Book details can be added from the admin page without a cover image.</p>
        </section>
      )}
    </main>
  );
}
