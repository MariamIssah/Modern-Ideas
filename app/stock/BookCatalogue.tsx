"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import type { Book } from "../data/catalog";

type PublicationGroup = {
  name: string;
  books: Book[];
};

export function BookCatalogue({ books }: { books: Book[] }) {
  const [search, setSearch] = useState("");
  const [publicationFilter, setPublicationFilter] = useState("");

  const publicationGroups = useMemo(() => {
    const groups = new Map<string, Book[]>();
    for (const book of books) {
      const publicationBooks = groups.get(book.series);
      if (publicationBooks) {
        publicationBooks.push(book);
      } else {
        groups.set(book.series, [book]);
      }
    }

    return Array.from(groups, ([name, publicationBooks]): PublicationGroup => ({
      name,
      books: publicationBooks,
    })).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }, [books]);

  const visibleGroups = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return publicationGroups
      .filter((group) => !publicationFilter || group.name === publicationFilter)
      .map((group) => ({
        ...group,
        visibleBooks: query
          ? group.books.filter((book) => book.title.toLocaleLowerCase().includes(query))
          : group.books,
      }))
      .filter((group) => group.visibleBooks.length > 0);
  }, [publicationFilter, publicationGroups, search]);

  const visibleBookCount = visibleGroups.reduce((count, group) => count + group.visibleBooks.length, 0);
  const publications = publicationGroups.map((group) => group.name);

  return (
    <section className="book-catalogue" aria-label="Books by publication">
      <div className="book-catalogue-controls">
        <label className="book-catalogue-field" htmlFor="book-title-search">
          Search by book title
          <input
            id="book-title-search"
            type="search"
            autoComplete="off"
            placeholder="e.g. Mathematics 6"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="book-catalogue-field" htmlFor="book-publication-filter">
          Filter by publication
          <select
            id="book-publication-filter"
            value={publicationFilter}
            onChange={(event) => setPublicationFilter(event.target.value)}
          >
            <option value="">All publications</option>
            {publications.map((publication) => (
              <option key={publication} value={publication}>{publication}</option>
            ))}
          </select>
        </label>
        <p className="book-catalogue-count" aria-live="polite">
          Showing {visibleBookCount} of {books.length} books across {visibleGroups.length} publications
        </p>
      </div>

      {visibleGroups.length ? (
        <div className="book-publication-list">
          {visibleGroups.map((group) => (
            <details className="book-publication" key={group.name}>
              <summary className="book-publication__summary">
                <span className="book-publication__name">{group.name}</span>
                <span className="book-publication__count">
                  {group.visibleBooks.length} {group.visibleBooks.length === 1 ? "book" : "books"}
                </span>
                <span className="book-publication__toggle" aria-hidden="true" />
              </summary>
              <div className="table-wrap book-publication__table">
                <table className="inventory-table" aria-label={`${group.name} books`}>
                  <thead>
                    <tr>
                      <th scope="col">Book</th>
                      <th scope="col">Subject</th>
                      <th scope="col">Class</th>
                      <th scope="col">Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.visibleBooks.map((book) => (
                      <tr key={book.id}>
                        <td data-label="Book">
                          <div className="inventory-book">
                            {book.image ? (
                              <span className="inventory-book__cover">
                                <Image src={book.image} alt="" fill sizes="38px" unoptimized />
                              </span>
                            ) : (
                              <span
                                className="book-cover-placeholder book-cover-placeholder--thumbnail"
                                aria-label="No cover image available"
                              >
                                No cover
                              </span>
                            )}
                            <span>{book.title}</span>
                          </div>
                        </td>
                        <td data-label="Subject">{book.subject}</td>
                        <td data-label="Class">{book.level}</td>
                        <td data-label="Price">
                          {book.price === null ? "Price on request" : `GHS ${book.price}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </div>
      ) : (
        <p className="panel book-catalogue-empty" role="status">
          No books match your search. Try another title or choose a different publication.
        </p>
      )}
    </section>
  );
}
