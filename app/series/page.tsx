import Link from "next/link";
import Image from "next/image";
import { getCatalogueBooks, getCatalogueSeries } from "../lib/supabase";

export default async function SeriesPage() {
  const [books, seriesList] = await Promise.all([getCatalogueBooks(), getCatalogueSeries()]);

  return (
    <main className="page-shell">
      <div className="page-intro">
        <p className="eyebrow">Browse by series</p>
        <h2>Every series has its own learning path</h2>
        <p>Explore the books available in each series and choose the level that matches your school or class.</p>
      </div>

      <div className="series-grid-page">
        {seriesList.map((series, index) => {
          const seriesBooks = books.filter((book) => book.series === series);
          const representativeBook = seriesBooks.find((book) => book.image);
          const subjects = Array.from(new Set(seriesBooks.map((book) => book.subject)));
          const levels = Array.from(new Set(seriesBooks.map((book) => book.level)));
          return (
            <article key={series} className="feature-card feature-card--wide">
              <div className="series-card-banner">
                  {representativeBook?.image && (
                  <Image
                    src={representativeBook.image}
                    alt={`${series} book cover`}
                    fill
                    sizes="(max-width: 700px) 100vw, 33vw"
                    className="series-card-banner__image"
                    loading={index === 0 ? "eager" : "lazy"}
                    unoptimized
                  />
                  )}
                  <span>{series}</span>
                  <strong>{seriesBooks.length} {seriesBooks.length === 1 ? "book" : "books"}</strong>
              </div>
              <div className="feature-card__header">
                <div>
                  <p className="mini-label">{subjects.length} subjects · {levels.length} classes/levels</p>
                  <h3>{series}</h3>
                </div>
                <Link href={`/series/${encodeURIComponent(series)}`} className="inline-link">
                  View books
                </Link>
              </div>

              <div className="mini-tag-list">
                {levels.map((level) => (
                  <span key={`${series}-${level}`} className="mini-tag">{level}</span>
                ))}
              </div>
              <div className="series-subject-list" aria-label={`Subjects in ${series}`}>
                {subjects.map((subject) => <span key={`${series}-${subject}`}>{subject}</span>)}
              </div>
            </article>
          );
        })}
      </div>
    </main>
  );
}
