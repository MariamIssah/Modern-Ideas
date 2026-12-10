type BookSource = {
  series: string;
  imageSeries?: string;
  file: string;
  subject: string;
  level: string;
};

export type Book = {
  id: string;
  title: string;
  series: string;
  level: string;
  subject: string;
  price: number | null;
  image: string | null;
};

const bookSources: BookSource[] = [
  { series: "Adwempa Ara Nko Publication", file: "Fantse comb.jpeg", subject: "Fantse", level: "Basic 7-9 (Combined)" },
  { series: "AHYESE MFANTSE", file: "Mfantse 9 - 65.jpeg", subject: "Mfantse", level: "Basic 9" },
  { series: "Bio Series", file: "French Comb - 150.jpeg", subject: "French", level: "Basic 7-9 (Combined)" },
  { series: "Don Series", file: "Social Studies comb.jpeg", subject: "Social Studies", level: "Basic 7-9 (Combined)" },
  { series: "EBS Series", file: "Computing Comb - 160.jpg", subject: "Computing", level: "Basic 7-9 (Combined)" },
  { series: "EBS Series", file: "English Comb - 160.jpeg", subject: "English", level: "Basic 7-9 (Combined)" },
  { series: "EBS Series", file: "Numeracy KG 1 - 55.jpg", subject: "Numeracy", level: "KG 1" },
  { series: "EBS Series", file: "RME Comb - 130.jpg", subject: "RME", level: "Basic 7-9 (Combined)" },
  { series: "EBS Series", file: "Science 9 - 70.jpeg", subject: "Science", level: "Basic 9" },
  { series: "Excellence Series", file: "Computing Comb - 145.jpeg", subject: "Computing", level: "Basic 7-9 (Combined)" },
  { series: "Excellence Series", file: "Creative Arts Comb - 145.jpeg", subject: "Creative Arts", level: "Basic 7-9 (Combined)" },
  { series: "Excellence Series", file: "English Comb - 145.jpeg", subject: "English", level: "Basic 7-9 (Combined)" },
  { series: "Excellence Series", file: "Mathematics Comb - 145.jpeg", subject: "Mathematics", level: "Basic 7-9 (Combined)" },
  { series: "Flamingo", file: "Social Studies Comb - 140.jpeg", subject: "Social Studies", level: "Basic 7-9 (Combined)" },
  { series: "Golden Series", file: "Computing 1.jpg", subject: "Computing", level: "Basic 1" },
  { series: "Golden Series", file: "Computing 3.jpg", subject: "Computing", level: "Basic 3" },
  { series: "Golden Series", file: "Computing 5.jpg", subject: "Computing", level: "Basic 5" },
  { series: "Golden Series", file: "Creative Arts 2.jpg", subject: "Creative Arts", level: "Basic 2" },
  { series: "Golden Series", file: "Creative Arts 6.jpg", subject: "Creative Arts", level: "Basic 6" },
  { series: "Golden Series", file: "English 1 - 70.jpg", subject: "English", level: "Basic 1" },
  { series: "Golden Series", file: "English 2 -70.jpg", subject: "English", level: "Basic 2" },
  { series: "Golden Series", file: "English 3 - 70.jpg", subject: "English", level: "Basic 3" },
  { series: "Golden Series", file: "English 4.jpeg", subject: "English", level: "Basic 4" },
  { series: "Golden Series", file: "English 5.jpg", subject: "English", level: "Basic 5" },
  { series: "Golden Series", file: "English 6.jpg", subject: "English", level: "Basic 6" },
  { series: "Golden Series", file: "English 7 - 70.jpg", subject: "English", level: "Basic 7" },
  { series: "Golden Series", file: "English 8.jpg", subject: "English", level: "Basic 8" },
  { series: "Golden Series", file: "English 9.jpg", subject: "English", level: "Basic 9" },
  { series: "Golden Series", file: "English Kg 2.jpg", subject: "English", level: "KG 2" },
  { series: "Golden Series", file: "Mathematics 3.jpg", subject: "Mathematics", level: "Basic 3" },
  { series: "Golden Series", file: "Mathematics 6.jpg", subject: "Mathematics", level: "Basic 6" },
  { series: "Golden Series", file: "Mathematics 8.jpg", subject: "Mathematics", level: "Basic 8" },
  { series: "Golden Series", file: "Mathematics 9.jpg", subject: "Mathematics", level: "Basic 9" },
  { series: "Prof and Figures Series", file: "Simplified Economics SHS Comb.jpg", subject: "Simplified Economics", level: "SHS (combined)" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "Career Technology 8 - 70.jpg", subject: "Career Technology", level: "Basic 8" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "Career Technology 9 - 70.jpg", subject: "Career Technology", level: "Basic 9" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "Career Technology Comb - 145.jpeg", subject: "Career Technology", level: "Basic 7-9 (Combined)" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "Computing 8 - 70.png", subject: "Computing", level: "Basic 8" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "Computing Comb - 160.jpg", subject: "Computing", level: "Basic 7-9 (Combined)" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "French 7 - 70.jpg", subject: "Communicative French", level: "Basic 7" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "RME 7 - 60.jpg", subject: "RME", level: "Basic 7" },
  { series: "Victory Books", imageSeries: "Victory Series", file: "RME 9 - 60.jpg", subject: "RME", level: "Basic 9" },
];

const getFilenamePrice = (file: string) => {
  const match = file.match(/-\s*(\d+)(?=\.[^.]+$)/);
  return match ? Number(match[1]) : null;
};

const explicitPrices = new Map<string, Set<number>>();
const catalogueLevels = [
  ...Array.from({ length: 9 }, (_, index) => `Basic ${index + 1}`),
  "Basic 7-9 (Combined)",
];
const requestedSeries = [
  "Victory Books",
  "Excellence Series",
  "EBS Series",
  "Golden Series",
  "Prof and Figures Series",
  "Don Series",
];
const requestedSubjects = [
  "Science",
  "Computing",
  "English",
  "Mathematics",
  "RME",
  "History",
  "Creative Arts",
  "Career Technology",
  "Our World and Our People",
  "Communicative French",
  "Physical Education",
];
const requestedSubjectLevels = [
  ...Array.from({ length: 9 }, (_, index) => `Basic ${index + 1}`),
  "Basic 7-9 (Combined)",
];

const earlyChildhoodSeries = [
  "Excellence Series",
  "EBS Series",
  "Golden Series",
  "Victory Books",
  "Prof and Figures Series",
];
const nurserySubjects = [
  "Coloring",
  "Numeracy",
  "Creative Arts",
  "Our World and Our People",
  "Comprehensive Reading",
  "Phonics",
  "Scribbling",
];
const kgSubjects = [
  "Literacy",
  "Numeracy",
  "Creative Arts",
  "Our World and Our People",
  "Coloring",
  "Comprehensive Reading",
  "Phonics",
  "Scribble",
];

export function isSubjectAllowedForLevel(subject: string, level: string) {
  const normalizedSubject = subject.trim().toLocaleLowerCase();
  const isNurseryOrKg = /^(nursery|kg)\s+[12]$/i.test(level.trim());

  if (normalizedSubject === "numeracy") return isNurseryOrKg;
  if (normalizedSubject === "mathematics") return !isNurseryOrKg;
  return true;
}

for (const source of bookSources) {
  const price = getFilenamePrice(source.file);
  if (price === null) continue;

  const key = `${source.series}|${source.level}`;
  const prices = explicitPrices.get(key) ?? new Set<number>();
  prices.add(price);
  explicitPrices.set(key, prices);
}

const booksWithCovers: Book[] = bookSources
  .map((source, index) => {
    const key = `${source.series}|${source.level}`;
    const classPrices = explicitPrices.get(key);
    const price = getFilenamePrice(source.file) ??
      (classPrices?.size === 1 ? Array.from(classPrices)[0] : null);

    return {
      id: `book-${index + 1}`,
      title: source.file.replace(/\.[^.]+$/, "").replace(/\s*-\s*\d+$/, ""),
      series: source.series,
      level: source.level,
      subject: source.subject,
      price,
      image: `/books/${encodeURIComponent(source.imageSeries ?? source.series)}/${encodeURIComponent(source.file)}`,
    };
  })
  .filter((book) => isSubjectAllowedForLevel(book.subject, book.level));

const previousAhyesePlaceholderIds = new Map([
  ["KG 1", "book-43"],
  ["KG 2", "book-44"],
  ["Basic 1", "book-45"],
  ["Basic 2", "book-46"],
  ["Basic 3", "book-47"],
  ["Basic 4", "book-48"],
  ["Basic 5", "book-49"],
  ["Basic 6", "book-50"],
  ["Basic 7", "book-51"],
  ["Basic 8", "book-52"],
  ["Basic 7-9 (Combined)", "book-53"],
]);

const makeGeneratedId = (series: string, subject: string, level: string) =>
  `catalog-${`${series}-${subject}-${level}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+$/g, "")}`;
const existingBookKeys = new Set(
  booksWithCovers.map((book) => `${book.series}|${book.subject}|${book.level}`),
);
const subjectsBySeries = new Map<string, Set<string>>();
for (const book of booksWithCovers) {
  const subjects = subjectsBySeries.get(book.series) ?? new Set<string>();
  subjects.add(book.subject);
  subjectsBySeries.set(book.series, subjects);
}

const booksWithoutCovers: Book[] = [];
for (const [series, subjects] of subjectsBySeries) {
  if (series === "Flamingo") continue;

  const seriesLevels = series === "Adwempa Ara Nko Publication"
    ? catalogueLevels.filter((level) => level !== "KG 1" && level !== "KG 2")
    : catalogueLevels;

  for (const subject of subjects) {
    for (const level of seriesLevels) {
      if (!isSubjectAllowedForLevel(subject, level)) continue;
      if (existingBookKeys.has(`${series}|${subject}|${level}`)) continue;

      const classPrices = explicitPrices.get(`${series}|${level}`);
      const id = series === "AHYESE MFANTSE" && subject === "Mfantse"
        ? previousAhyesePlaceholderIds.get(level) ?? makeGeneratedId(series, subject, level)
        : makeGeneratedId(series, subject, level);

      booksWithoutCovers.push({
        id,
        title: `${subject} - ${level}`,
        series,
        level,
        subject,
        price: classPrices?.size === 1 ? Array.from(classPrices)[0] : null,
        image: null,
      });
    }
  }
}

const generatedBookKeys = new Set(
  [...booksWithCovers, ...booksWithoutCovers].map((book) => `${book.series}|${book.subject}|${book.level}`),
);
for (const series of requestedSeries) {
  for (const subject of requestedSubjects) {
    for (const level of requestedSubjectLevels) {
      const key = `${series}|${subject}|${level}`;
      if (generatedBookKeys.has(key)) continue;

      const classPrices = explicitPrices.get(`${series}|${level}`);
      booksWithoutCovers.push({
        id: makeGeneratedId(series, subject, level),
        title: `${subject} - ${level}`,
        series,
        level,
        subject,
        price: classPrices?.size === 1 ? Array.from(classPrices)[0] : null,
        image: null,
      });
      generatedBookKeys.add(key);
    }
  }
}

for (const series of earlyChildhoodSeries) {
  for (const level of ["Nursery 1", "Nursery 2"]) {
    for (const subject of nurserySubjects) {
      const key = `${series}|${subject}|${level}`;
      if (!isSubjectAllowedForLevel(subject, level)) continue;
      if (generatedBookKeys.has(key)) continue;

      booksWithoutCovers.push({
        id: makeGeneratedId(series, subject, level),
        title: `${subject} - ${level}`,
        series,
        level,
        subject,
        price: null,
        image: null,
      });
      generatedBookKeys.add(key);
    }
  }

  for (const level of ["KG 1", "KG 2"]) {
    for (const subject of kgSubjects) {
      const key = `${series}|${subject}|${level}`;
      if (!isSubjectAllowedForLevel(subject, level)) continue;
      if (generatedBookKeys.has(key)) continue;

      booksWithoutCovers.push({
        id: makeGeneratedId(series, subject, level),
        title: `${subject} - ${level}`,
        series,
        level,
        subject,
        price: null,
        image: null,
      });
      generatedBookKeys.add(key);
    }
  }
}

export const books: Book[] = [...booksWithCovers, ...booksWithoutCovers];

export const seriesList = Array.from(new Set(books.map((book) => book.series)));

export const levelOrder = [
  "Creche",
  "Nursery 1",
  "Nursery 2",
  "KG 1",
  "KG 2",
  ...Array.from({ length: 9 }, (_, index) => `Basic ${index + 1}`),
  "Basic 7-9 (Combined)",
  "JHS 1",
  "JHS 2",
  "JHS 3",
  "SHS 1",
  "SHS 2",
  "SHS 3",
  "SHS (combined)",
];

export const levels = levelOrder.filter((level) => books.some((book) => book.level === level));

export const defaultOrderForm = {
  customerName: "",
  school: "",
  phone: "",
  location: "",
  notes: "",
};
