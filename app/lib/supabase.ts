import {
  books as initialBooks,
  isSubjectAllowedForLevel,
  seriesList as initialSeries,
} from "../data/catalog";

export type Publication = {
  id: string;
  name: string;
};

export type StoredBook = {
  id: string;
  title: string;
  series: string;
  level: string;
  subject: string;
  price: number | null;
  image: string | null;
};

type PriceOverride = {
  book_id: string;
  price: number | null;
};

type BookOverride = Omit<StoredBook, "id"> & {
  book_id: string;
};

type SupabaseConfiguration = {
  url: string;
  serviceRoleKey: string;
};

type SupabaseAuthConfiguration = {
  url: string;
  anonKey: string;
};

export function isSupabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function isSupabaseAuthConfigured() {
  return Boolean(
    process.env.SUPABASE_URL &&
    (process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  );
}

export function getSupabaseAuthConfiguration(): SupabaseAuthConfiguration {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) {
    throw new Error("Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.");
  }
  return { url: url.replace(/\/+$/, ""), anonKey };
}

function getSupabaseConfiguration(): SupabaseConfiguration {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  return { url: url.replace(/\/+$/, ""), serviceRoleKey };
}

export async function supabaseRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const { url, serviceRoleKey } = getSupabaseConfiguration();
  const response = await fetch(`${url}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...init.headers,
    },
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase request failed (${response.status}): ${detail}`);
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function getAdditionalBooks(): Promise<StoredBook[]> {
  if (!isSupabaseConfigured()) return [];
  return supabaseRequest<StoredBook[]>(
    "/rest/v1/catalog_books?select=id,title,series,level,subject,price,image&order=created_at.desc",
  );
}

export async function getCatalogueBooks() {
  if (!isSupabaseConfigured()) {
    return initialBooks.filter((book) => isSubjectAllowedForLevel(book.subject, book.level));
  }

  const [additionalBooks, priceOverrides, bookOverrides] = await Promise.all([
    getAdditionalBooks(),
    supabaseRequest<PriceOverride[]>("/rest/v1/catalog_price_overrides?select=book_id,price"),
    supabaseRequest<BookOverride[]>(
      "/rest/v1/catalog_book_overrides?select=book_id,title,series,level,subject,price,image",
    ),
  ]);
  const prices = new Map(priceOverrides.map((override) => [override.book_id, override.price]));
  const booksById = new Map(bookOverrides.map((override) => [override.book_id, override]));
  const originalBooks = initialBooks.map((book) =>
    booksById.has(book.id)
      ? { ...book, ...booksById.get(book.id), id: book.id }
      : prices.has(book.id)
        ? { ...book, price: prices.get(book.id) ?? null }
        : book,
  );
  const updatedBooks = additionalBooks.map((book) =>
    prices.has(book.id) ? { ...book, price: prices.get(book.id) ?? null } : book,
  );

  return [...updatedBooks, ...originalBooks].filter((book) =>
    isSubjectAllowedForLevel(book.subject, book.level),
  );
}

export async function getCatalogueSeries() {
  if (!isSupabaseConfigured()) return initialSeries;
  const publications = await supabaseRequest<Publication[]>(
    "/rest/v1/catalog_publications?select=id,name&order=name",
  );
  return Array.from(new Set([...initialSeries, ...publications.map((item) => item.name)]));
}
