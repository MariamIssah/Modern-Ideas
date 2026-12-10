import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";
import { books as initialBooks, isSubjectAllowedForLevel } from "../../../data/catalog";
import { getCatalogueBooks, supabaseRequest, type StoredBook } from "../../../lib/supabase";

type BookOverride = Omit<StoredBook, "id"> & {
  book_id: string;
};

export async function GET() {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    return Response.json({ books: await getCatalogueBooks() });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request must come from this website." }, { status: 403 });
  }
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null) {
      return Response.json({ error: "Book details are required." }, { status: 400 });
    }

    const record = body as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id : "";
    const title = typeof record.title === "string" ? record.title.trim() : "";
    const series = typeof record.series === "string" ? record.series.trim() : "";
    const level = typeof record.level === "string" ? record.level.trim() : "";
    const subject = typeof record.subject === "string" ? record.subject.trim() : "";
    const image =
      typeof record.image === "string"
        ? record.image.trim()
        : record.image === null
          ? null
          : undefined;
    const value = record.price;
    const price =
      value === null || value === ""
        ? null
        : typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 99_999_999.99
          ? Math.round(value * 100) / 100
          : undefined;
    if (
      !id || id.length > 80 ||
      !title || title.length > 180 ||
      !series || series.length > 120 ||
      !level || level.length > 80 ||
      !subject || subject.length > 120 ||
      image === undefined ||
      price === undefined
    ) {
      return Response.json({ error: "Enter a valid title, publication, subject, level, and price." }, { status: 400 });
    }
    if (!isSubjectAllowedForLevel(subject, level)) {
      return Response.json({ error: "Use Numeracy for Nursery and KG, and Mathematics for other class levels." }, { status: 400 });
    }

    const initialBook = initialBooks.find((book) => book.id === id);
    const publications = await supabaseRequest<Array<{ name: string }>>(
      "/rest/v1/catalog_publications?select=name",
    );
    if (!publications.some((publication) => publication.name === series) && series !== initialBook?.series) {
      return Response.json({ error: "Choose an existing publication." }, { status: 400 });
    }

    const configuredSupabaseUrl = process.env.SUPABASE_URL;
    const expectedImagePrefix = configuredSupabaseUrl
      ? `${configuredSupabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/book-covers/`
      : "";
    if (
      (image !== null && image !== initialBook?.image && (!expectedImagePrefix || !image.startsWith(expectedImagePrefix))) ||
      (!initialBook && image === null)
    ) {
      return Response.json({ error: "Use the existing cover image or upload a valid book cover." }, { status: 400 });
    }

    if (initialBook) {
      const saved = await supabaseRequest<Array<BookOverride>>(
        "/rest/v1/catalog_book_overrides?on_conflict=book_id&select=book_id,title,series,level,subject,price,image",
        {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify({ book_id: id, title, series, level, subject, price, image }),
        },
      );
      if (saved.length === 0) {
        return Response.json({ error: "The book update was not saved. Try again." }, { status: 500 });
      }
      const updatedBook = saved[0];
      return Response.json({
        book: {
          id,
          title: updatedBook.title,
          series: updatedBook.series,
          level: updatedBook.level,
          subject: updatedBook.subject,
          price: updatedBook.price,
          image: updatedBook.image,
        },
      });
    }

    const updated = await supabaseRequest<StoredBook[]>(
      `/rest/v1/catalog_books?id=eq.${encodeURIComponent(id)}&select=id,title,series,level,subject,price,image`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ title, series, level, subject, price, image }),
      },
    );
    if (updated.length === 0) {
      return Response.json({ error: "Book was not found. Refresh the catalogue and try again." }, { status: 404 });
    }

    return Response.json({ book: updated[0] });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request must come from this website." }, { status: 403 });
  }
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null) {
      return Response.json({ error: "Book details are required." }, { status: 400 });
    }

    const record = body as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    const series = typeof record.series === "string" ? record.series.trim() : "";
    const level = typeof record.level === "string" ? record.level.trim() : "";
    const subject = typeof record.subject === "string" ? record.subject.trim() : "";
    const image = typeof record.image === "string" ? record.image.trim() : null;
    const priceValue = record.price;
    const price =
      priceValue === "" || priceValue === null
        ? null
        : typeof priceValue === "number" && Number.isFinite(priceValue) && priceValue >= 0
          ? priceValue
          : undefined;
    const configuredSupabaseUrl = process.env.SUPABASE_URL;
    const expectedImagePrefix = configuredSupabaseUrl
      ? `${configuredSupabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/book-covers/`
      : "";

    if (!title || title.length > 180 || !series || !level || level.length > 80 ||
        !subject || subject.length > 120 ||
        (image !== null && (!expectedImagePrefix || !image.startsWith(expectedImagePrefix)))) {
      return Response.json({ error: "Enter a title, publication, level and subject, with an uploaded cover image if available." }, { status: 400 });
    }
    if (!isSubjectAllowedForLevel(subject, level)) {
      return Response.json({ error: "Use Numeracy for Nursery and KG, and Mathematics for other class levels." }, { status: 400 });
    }
    if (price === undefined) {
      return Response.json({ error: "Price must be a non-negative number or left blank." }, { status: 400 });
    }

    const created = await supabaseRequest<StoredBook[]>(
      "/rest/v1/catalog_books?select=id,title,series,level,subject,price,image",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ title, series, level, subject, price, image }),
      },
    );
    return Response.json({ book: created[0] }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
