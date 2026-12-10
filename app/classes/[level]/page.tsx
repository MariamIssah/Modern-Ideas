import Link from "next/link";
import Image from "next/image";
import { getCatalogueBooks } from "../../lib/supabase";

export default async function LevelDetailPage({ params }: PageProps<"/classes/[level]">) {
  const { level: encodedLevel } = await params;
  const level = decodeURIComponent(encodedLevel);
  const books = await getCatalogueBooks();
  const levelBooks = books.filter((book) => book.level === level);

  return (
    <main className="page-shell">
      <div className="page-intro">
        <p className="eyebrow">Class level</p>
        <h2>{level}</h2>
        <p>Recommended books and subjects for this learner stage.</p>
      </div>

      <div className="breadcrumbs">
        <Link href="/">Home</Link>
        <span>/</span>
        <Link href="/classes">Classes</Link>
        <span>/</span>
        <span>{level}</span>
      </div>

      <div className="book-grid book-grid--detail">
        {levelBooks.map((book) => (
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
                <span>{book.series}</span>
                <span>{book.subject}</span>
              </div>

              <div className="book-foot">
                <strong>{book.price === null ? "Price on request" : `GHS ${book.price}`}</strong>
                <Link href="/orders" className="inline-button">
                  Order now
                </Link>
              </div>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
