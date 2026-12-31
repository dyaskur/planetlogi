import { expect, test, type Page } from "@playwright/test";

type Locale = "en" | "id";

type DiagramFixture = {
  code: string;
  grade: number;
  difficulty: number;
  skillCode: string;
  skillName: string;
  inputType: "single_numeric" | "multi_numeric" | "mcq";
  stem: Record<Locale, string>;
  options?: Array<{ key: string; label: string }>;
  diagram: { type: string; params: Record<string, unknown> };
  aria: Record<Locale, string>;
  forbidden: RegExp[];
  hasSvg: boolean;
};

const FIXTURES: DiagramFixture[] = [
  {
    code: "PL-CUR-G6-228", grade: 6, difficulty: 3, skillCode: "hots-draw-models-g6",
    skillName: "Fractions", inputType: "single_numeric",
    stem: {
      en: "Three sevenths of the apples are red and the remaining 32 are green. How many apples are there?",
      id: "Tiga per tujuh apel berwarna merah dan 32 sisanya hijau. Berapa jumlah seluruh apel?",
    },
    diagram: { type: "bar_model", params: { bars: [
      { label: "M", value: "3 u", relativeWidth: 3 / 7 },
      { label: "H", value: "32", relativeWidth: 4 / 7 },
      { label: "Total", value: "?", whole: true },
    ] } },
    aria: { en: "Total: ?", id: "Total: ?" }, forbidden: [/56/], hasSvg: false,
  },
  {
    code: "PL-CUR-G2-073", grade: 2, difficulty: 2, skillCode: "wp-bar-model-part-whole",
    skillName: "Part and whole", inputType: "single_numeric",
    stem: { en: "How many caps did Budi collect?", id: "Berapa tutup botol yang dikumpulkan Budi?" },
    diagram: { type: "bar_model", params: { bars: [
      { label: "Alya", value: "96", relativeWidth: 96 / 185 },
      { label: "Budi", value: "?", remainingShare: true },
      { label: "Total", value: "185", whole: true },
    ] } },
    aria: { en: "Budi: ?", id: "Budi: ?" }, forbidden: [/89/], hasSvg: false,
  },
  {
    code: "g3_two_step_mul_div", grade: 3, difficulty: 3, skillCode: "wp-two-step-mul-div",
    skillName: "Multiply and share", inputType: "single_numeric",
    stem: { en: "Share 7 crates of 18 apples among 3 teams.", id: "Bagikan 7 peti berisi 18 apel per peti kepada 3 tim." },
    diagram: { type: "object_count", params: { groups: 7, perGroup: 18, icon: "cube" } },
    aria: { en: "7 equal groups with 18 objects", id: "7 kelompok sama banyak dengan 18 benda" },
    forbidden: [/126|42/], hasSvg: false,
  },
  {
    code: "g3_money_add_sub", grade: 3, difficulty: 2, skillCode: "measure-money-total-g3",
    skillName: "Adding prices", inputType: "single_numeric",
    stem: { en: "How much do the two items cost together?", id: "Berapa total harga kedua barang?" },
    diagram: { type: "bar_model", params: { bars: [
      { label: "A", units: 390, value: "390" },
      { label: "B", units: 120, value: "120" },
      { label: "Total", parts: [390, 120], value: "?" },
    ] } },
    aria: { en: "Total: ?", id: "Total: ?" },
    forbidden: [/510/], hasSvg: false,
  },
  {
    code: "fraction-three", grade: 2, difficulty: 2, skillCode: "frac-intro-compare",
    skillName: "Unit fractions", inputType: "single_numeric",
    stem: { en: "How many parts are shaded across all three bars?", id: "Berapa jumlah bagian yang diarsir pada ketiga batang?" },
    diagram: { type: "fraction_compare", params: { fractions: [[1, 6], [1, 4], [1, 12]] } },
    aria: { en: "Fraction bar: 1 of 6", id: "Batang pecahan: 1 dari 6" },
    forbidden: [/largest|greatest|terbesar/i], hasSvg: true,
  },
  {
    code: "blocks", grade: 1, difficulty: 2, skillCode: "num-place-value-100",
    skillName: "Blocks", inputType: "single_numeric",
    stem: { en: "How many cubes in all?", id: "Berapa jumlah semua kubus?" },
    diagram: { type: "place_value_blocks", params: { tens: 9, ones: 8 } },
    aria: { en: "9 rods of ten and 8 single cubes", id: "9 batang puluhan dan 8 kubus satuan" },
    forbidden: [/98/], hasSvg: true,
  },
  {
    code: "PL-CUR-G3-238",
    grade: 3,
    difficulty: 2,
    skillCode: "data-bar-chart-read",
    skillName: "Read Bar Graphs",
    inputType: "single_numeric",
    stem: {
      en: "The chart shows visits to three library corners. Draw a picture graph using one star for every 2 visits. How many stars belong to corners A and B altogether?",
      id: "Diagram menunjukkan kunjungan ke tiga sudut perpustakaan. Buat piktogram dengan satu bintang untuk setiap 2 kunjungan. Berapa bintang untuk sudut A dan B jika digabung?",
    },
    diagram: {
      type: "bar_chart",
      params: {
        bars: [
          { label: "A", value: 8 },
          { label: "B", value: 10 },
          { label: "C", value: 14 },
        ],
        orientation: "vertical",
        tickStep: 2,
      },
    },
    aria: {
      en: "Vertical bar chart, axis in steps of 2.",
      id: "Diagram batang vertikal, skala sumbu 2 per garis.",
    },
    forbidden: [/\b9\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G3-240",
    grade: 3,
    difficulty: 3,
    skillCode: "data-bar-chart-read",
    skillName: "Read Bar Graphs",
    inputType: "single_numeric",
    stem: {
      en: "A graph shows three loads of bottles. A recount finds that load C has four groups of five tally marks and three loose marks. By how many bottles should bar C be shortened?",
      id: "Diagram menunjukkan tiga muatan botol. Hitungan ulang untuk muatan C menghasilkan empat kelompok lima turus dan tiga turus lepas. Batang C harus dipendekkan sebanyak berapa botol?",
    },
    diagram: {
      type: "bar_chart",
      params: {
        bars: [
          { label: "A", value: 20 },
          { label: "B", value: 10 },
          { label: "C", value: 25 },
        ],
        orientation: "horizontal",
        tickStep: 5,
      },
    },
    aria: {
      en: "Horizontal bar chart, axis in steps of 5.",
      id: "Diagram batang horizontal, skala sumbu 5 per garis.",
    },
    forbidden: [/\b2\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G4-180",
    grade: 4,
    difficulty: 1,
    skillCode: "geo-composite-area",
    skillName: "Area of Two Joined Rectangles",
    inputType: "single_numeric",
    stem: {
      en: "Use the Split and Add method on this L-shaped patio. What is its total area in m²?",
      id: "Gunakan cara bagi lalu jumlahkan pada teras berbentuk huruf L ini. Berapa m² luas seluruhnya?",
    },
    diagram: {
      type: "composite_rect",
      params: { leftH: 8, rightH: 4, shape: "l_shape", stepW: 5, topW: 3, unit: "m" },
    },
    aria: {
      en: "Composite figure (m):",
      id: "Bangun gabungan (m):",
    },
    forbidden: [/\b44\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G4-183",
    grade: 4,
    difficulty: 3,
    skillCode: "geo-composite-area",
    skillName: "Area of Two Joined Rectangles",
    inputType: "single_numeric",
    stem: {
      en: "Find the total area (in m²) of this stepped stage by inferring the missing bottom width first.",
      id: "Tentukan luas total (dalam m²) panggung bertingkat ini dengan menurunkan lebar alas bawahnya terlebih dahulu.",
    },
    diagram: {
      type: "composite_rect",
      params: { baseH: 8, leftStep: 5, rightStep: 5, shape: "t_step", topH: 4, topW: 4, unit: "m" },
    },
    aria: {
      en: "Composite figure (m):",
      id: "Bangun gabungan (m):",
    },
    forbidden: [/\b128\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-135",
    grade: 6,
    difficulty: 2,
    skillCode: "geo-composite-circles",
    skillName: "Composite Circle Figures",
    inputType: "single_numeric",
    stem: {
      en: "A square tile of side 14 cm has one unshaded quarter circle of radius 14 cm inside it. Using π = 22/7, find the area of the shaded corner (in cm²).",
      id: "Ubin persegi bersisi 14 cm memiliki satu seperempat lingkaran putih berjari-jari 14 cm di dalamnya. Dengan π = 22/7, hitung luas sudut yang diarsir (dalam cm²).",
    },
    diagram: {
      type: "composite_circle",
      params: { sideLabel: "14 cm", variant: "square_minus_quadrant" },
    },
    aria: {
      en: "Composite circle figure with side 14 cm",
      id: "Bangun gabungan lingkaran dengan sisi 14 cm",
    },
    forbidden: [/\b42\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-137",
    grade: 6,
    difficulty: 3,
    skillCode: "geo-composite-circles",
    skillName: "Composite Circle Figures",
    inputType: "single_numeric",
    stem: {
      en: "Look at the shaded leaf (lens) inside the 14 cm square, formed by two opposite quarter-circle arcs. Using π = 22/7, calculate the perimeter of the shaded leaf in cm.",
      id: "Perhatikan daerah daun terarsir di dalam persegi bersisi 14 cm yang dibatasi dua busur seperempat lingkaran berhadapan. Dengan π = 22/7, hitung keliling daun terarsir (dalam cm).",
    },
    diagram: {
      type: "composite_circle",
      params: { sideLabel: "14 cm", variant: "rugby_ball" },
    },
    aria: {
      en: "Composite circle figure with side 14 cm",
      id: "Bangun gabungan lingkaran dengan sisi 14 cm",
    },
    forbidden: [/\b44\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-138",
    grade: 6,
    difficulty: 4,
    skillCode: "geo-composite-circles",
    skillName: "Composite Circle Figures",
    inputType: "single_numeric",
    stem: {
      en: "A craft banner is made from two 14 cm squares placed side by side with two white quarter circles removed as shown. Using π = 22/7, find the total shaded area in cm².",
      id: "Spanduk hias tersusun dari dua persegi bersisi 14 cm bersebelahan dengan dua seperempat lingkaran putih seperti pada gambar. Dengan π = 22/7, hitung total luas arsiran dalam cm².",
    },
    diagram: {
      type: "composite_circle",
      params: { sideLabel: "14 cm", variant: "two_quadrants_rect" },
    },
    aria: {
      en: "Composite circle figure with side 14 cm",
      id: "Bangun gabungan lingkaran dengan sisi 14 cm",
    },
    forbidden: [/\b84\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-159",
    grade: 6,
    difficulty: 1,
    skillCode: "geo-3d-nets",
    skillName: "Nets of 3D Solids",
    inputType: "mcq",
    stem: {
      en: "Look at the unfolded 2D cross net shown. Which 3D solid does it fold into?",
      id: "Perhatikan jaring-jaring salib 2D terbuka pada gambar. Bangun ruang apakah yang terbentuk jika dilipat?",
    },
    options: [
      { key: "A", label: "Square pyramid" },
      { key: "B", label: "Cylinder" },
      { key: "C", label: "Cube" },
      { key: "D", label: "Triangular prism" },
    ],
    diagram: { type: "cube_net", params: { layout: "cross_141" } },
    aria: {
      en: "Unfolded 2D net diagram",
      id: "Diagram jaring-jaring 2D terbuka",
    },
    forbidden: [/\bC\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-160",
    grade: 6,
    difficulty: 2,
    skillCode: "geo-3d-nets",
    skillName: "Nets of 3D Solids",
    inputType: "mcq",
    stem: {
      en: "Observe the 2–2–2 staircase arrangement of 6 squares. Can it fold into a closed cube without overlapping?",
      id: "Amati susunan tangga 2–2–2 dari 6 persegi berikut. Apakah dapat dilipat menjadi kubus tertutup tanpa tumpang tindih?",
    },
    options: [
      { key: "A", label: "No, two faces overlap" },
      { key: "B", label: "No, the top stays open" },
      { key: "C", label: "Only forms a pyramid" },
      { key: "D", label: "Yes, valid cube net" },
    ],
    diagram: { type: "cube_net", params: { layout: "stair_222" } },
    aria: {
      en: "Unfolded 2D net diagram",
      id: "Diagram jaring-jaring 2D terbuka",
    },
    forbidden: [/\bD\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-162",
    grade: 6,
    difficulty: 3,
    skillCode: "geo-3d-nets",
    skillName: "Nets of 3D Solids",
    inputType: "mcq",
    stem: {
      en: "Look at the straight 1×6 strip of squares shown. Why does it FAIL to fold into a closed cube?",
      id: "Perhatikan deretan lurus 1×6 persegi berikut. Mengapa susunan ini GAGAL dilipat menjadi kubus tertutup?",
    },
    options: [
      { key: "A", label: "Too few squares total" },
      { key: "B", label: "Faces overlap, ends open" },
      { key: "C", label: "Squares are not identical" },
      { key: "D", label: "It folds into a prism" },
    ],
    diagram: { type: "cube_net", params: { layout: "strip_16" } },
    aria: {
      en: "Unfolded 2D net diagram",
      id: "Diagram jaring-jaring 2D terbuka",
    },
    forbidden: [/\bB\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-165",
    grade: 6,
    difficulty: 4,
    skillCode: "geo-3d-nets",
    skillName: "Nets of 3D Solids",
    inputType: "mcq",
    stem: {
      en: "Check the offset 1–3–2 layout of 6 squares shown. How many squares share a direct edge with square X?",
      id: "Cermati pola geser 1–3–2 dari 6 persegi berikut. Berapa persegi yang menempel langsung pada sisi persegi X?",
    },
    options: [
      { key: "A", label: "1 square" },
      { key: "B", label: "2 squares" },
      { key: "C", label: "3 squares" },
      { key: "D", label: "4 squares" },
    ],
    diagram: {
      type: "cube_net",
      params: { labels: ["", "", "X", "", "", ""], layout: "offset_132" },
    },
    aria: {
      en: "Unfolded 2D net diagram",
      id: "Diagram jaring-jaring 2D terbuka",
    },
    forbidden: [/\bB\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-183",
    grade: 6,
    difficulty: 1,
    skillCode: "geo-quad-angles",
    skillName: "Angles in Quadrilaterals",
    inputType: "single_numeric",
    stem: {
      en: "The diagram shows a parallelogram with a bottom-left angle of 65°. Find the adjacent bottom-right angle marked ? (in degrees).",
      id: "Gambar menunjukkan jajar genjang dengan sudut kiri bawah 65°. Tentukan sudut kanan bawah yang bertanda ? (dalam derajat).",
    },
    diagram: {
      type: "quad_angle_figure",
      params: { angles: ["", "", "65°", "?"], shape: "parallelogram" },
    },
    aria: {
      en: "Quadrilateral angle diagram:",
      id: "Diagram sudut segi empat:",
    },
    forbidden: [/\b115\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-184",
    grade: 6,
    difficulty: 2,
    skillCode: "geo-quad-angles",
    skillName: "Angles in Quadrilaterals",
    inputType: "single_numeric",
    stem: {
      en: "In the rhombus shown, the bottom-left angle measures 72°. Using the opposite-angle property of a rhombus, what is the SUM of the bottom-left and top-right angles (in degrees)?",
      id: "Pada belah ketupat di gambar, sudut kiri bawah berukuran 72°. Dengan sifat sudut berhadapan belah ketupat, berapa JUMLAH sudut kiri bawah dan kanan atas (dalam derajat)?",
    },
    diagram: {
      type: "quad_angle_figure",
      params: { angles: ["", "?", "72°", ""], shape: "rhombus" },
    },
    aria: {
      en: "Quadrilateral angle diagram:",
      id: "Diagram sudut segi empat:",
    },
    forbidden: [/\b144\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-185",
    grade: 6,
    difficulty: 2,
    skillCode: "geo-quad-angles",
    skillName: "Angles in Quadrilaterals",
    inputType: "single_numeric",
    stem: {
      en: "The trapezium shown has one pair of parallel horizontal sides. If the bottom-left angle is 58°, calculate the top-left angle marked ? (in degrees).",
      id: "Trapesium pada gambar memiliki sepasang sisi mendatar sejajar. Jika sudut kiri bawah 58°, hitung sudut kiri atas yang bertanda ? (dalam derajat).",
    },
    diagram: {
      type: "quad_angle_figure",
      params: { angles: ["?", "", "58°", ""], shape: "trapezium" },
    },
    aria: {
      en: "Quadrilateral angle diagram:",
      id: "Diagram sudut segi empat:",
    },
    forbidden: [/\b122\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-167",
    grade: 6,
    difficulty: 1,
    skillCode: "geo-coord-grid",
    skillName: "Coordinates & Grid Routes",
    inputType: "multi_numeric",
    stem: {
      en: "Read the coordinates of point A on the grid. Enter its x-coordinate and y-coordinate.",
      id: "Bacalah posisi titik A pada bidang koordinat. Masukkan koordinat x dan koordinat y.",
    },
    diagram: {
      type: "coord_grid",
      params: { maxX: 6, maxY: 6, points: [{ label: "A", x: 3, y: 4 }] },
    },
    aria: {
      en: "Coordinate grid showing points",
      id: "Bidang koordinat menampilkan",
    },
    forbidden: [/\(3,\s*4\)|3,\s*4|x=3|y=4/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G6-210",
    grade: 6,
    difficulty: 3,
    skillCode: "data-pie-chart",
    skillName: "Read Pie Charts",
    inputType: "single_numeric",
    stem: {
      en: "The pie chart shows the favourite sports of 120 Grade 6 pupils using central angles around 360°. How many pupils chose Swimming (150°)?",
      id: "Diagram lingkaran menunjukkan olahraga favorit 120 siswa Kelas 6 dalam sudut pusat dari 360°. Berapa siswa yang memilih Renang (150°)?",
    },
    diagram: {
      type: "pie_chart",
      params: {
        slices: [
          { label: "Futsal", pct: 25, valueLabel: "90°" },
          { label: "Badminton", pct: 33, valueLabel: "120°" },
          { label: "Renang", pct: 42, valueLabel: "150°" },
        ],
      },
    },
    aria: {
      en: "Pie chart:",
      id: "Diagram lingkaran persentase:",
    },
    forbidden: [/\b50\b/],
    hasSvg: true,
  },
  {
    code: "PL-CUR-G4-077",
    grade: 4,
    difficulty: 4,
    skillCode: "num-mul-4x1",
    skillName: "Multiply 4-Digit by 1-Digit",
    inputType: "single_numeric",
    stem: {
      en: "In a school book drive, Class 4B collected 2 times as many rupiah as Class 4A, and Class 4C collected 3 times as many as Class 4B. If Class 4A collected Rp4,250, how many rupiah did ALL THREE classes collect together?",
      id: "Dalam penggalangan dana buku sekolah, Kelas 4B mengumpulkan 2 kali uang Kelas 4A, dan Kelas 4C mengumpulkan 3 kali uang Kelas 4B. Jika Kelas 4A mengumpulkan Rp4.250, berapa rupiah total uang KETIGA kelas itu?",
    },
    diagram: {
      type: "bar_model",
      params: {
        bars: [
          { label: "4A", units: 1, value: "4250" },
          { label: "4B", units: 2, value: "2×" },
          { label: "4C", units: 6, value: "3×4B" },
          { label: "Total", units: 9, value: "?" },
        ],
      },
    },
    aria: {
      en: "Bar model:",
      id: "Model batang:",
    },
    forbidden: [/\b38250\b/],
    hasSvg: false,
  },
  {
    code: "PL-CUR-G4-127",
    grade: 4,
    difficulty: 4,
    skillCode: "frac-of-set",
    skillName: "Fraction of a Set",
    inputType: "single_numeric",
    stem: {
      en: "The bar model shows Dewi's Rp80,000 budget. She spends 1/4 on stationery and 2/5 on snacks. How many rupiah does she have left?",
      id: "Model batang ini menunjukkan anggaran Dewi sebesar Rp80.000. Ia membelanjakan 1/4 untuk alat tulis dan 2/5 untuk camilan. Berapa rupiah uang yang tersisa?",
    },
    diagram: {
      type: "bar_model",
      params: {
        bars: [
          { label: "Total", units: 20, value: "80000" },
          { label: "1/4", units: 5, value: "?" },
          { label: "2/5", units: 8, value: "?" },
          { label: "?", units: 7, value: "?" },
        ],
      },
    },
    aria: {
      en: "Bar model:",
      id: "Model batang:",
    },
    forbidden: [/\b28000\b/],
    hasSvg: false,
  },
];

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;

const LOCALES: Locale[] = ["en", "id"];

function buildSession(locale: Locale) {
  const slots = FIXTURES.map((fixture, idx) => ({
    index: idx + 1,
    stageName: "Nebula",
    nodeShape: "CIRCLE",
    rewardSp: 1,
    status: "PENDING",
    earnedSp: 0,
    question: {
      id: `SVG-QA-${fixture.code}`,
      templateCode: fixture.code,
      seed: idx + 1,
      grade: fixture.grade,
      skillCode: fixture.skillCode,
      skillName: fixture.skillName,
      curriculumCode: "SINGAPORE_MOE",
      difficulty: fixture.difficulty,
      inputType: fixture.inputType,
      locale,
      stem: fixture.stem[locale],
      ttsText: fixture.stem[locale],
      hints: [],
      parts:
        fixture.inputType === "multi_numeric"
          ? [
              { key: "x", label: "x" },
              { key: "y", label: "y" },
            ]
          : [{ key: "answer" }],
      ...(fixture.options ? { options: fixture.options } : {}),
      diagram: fixture.diagram,
    },
  }));
  return {
    localDate: "2026-12-27",
    isOpen: true,
    tier: "ELEMENTARY",
    unlockedTiers: ["ELEMENTARY"],
    activeCurricula: ["SINGAPORE_MOE"],
    changeQuestionUsed: 0,
    changeQuestionLimit: 3,
    correctCount: 0,
    completedCount: 0,
    totalSpEarned: 0,
    completionBonusAwarded: false,
    todaySpBreakdown: { dailyOrbit: 0, starDuels: 0, sundayMeteor: 0, totalToday: 0 },
    slots,
  };
}

// The app shell sends signed-out visitors to login, so the lesson page needs a session.
async function mockStudentSession(page: Page, locale: Locale) {
  await page.route("**/api/v1/auth/me", async (route) => {
    await route.fulfill({
      json: {
        user: {
          id: "student-diagrams",
          role: "STUDENT",
          displayName: "Pilot Nova",
          preferredLocale: locale,
          timezone: "Asia/Jakarta",
          grade: 3,
        },
      },
    });
  });
}

async function mockDailyOrbit(page: Page, locale: Locale) {
  const session = buildSession(locale);
  await page.route("**/api/v1/daily-orbit/today**", async (route) => {
    await route.fulfill({ json: session });
  });
}

async function inspectDiagram(page: Page) {
  return page.evaluate(() => {
    const issues: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth) {
      issues.push(`document overflows horizontally: scrollWidth=${doc.scrollWidth}, clientWidth=${doc.clientWidth}`);
    }
    const root = document.querySelector<HTMLElement>("main svg[role='img'], main div[role='img']");
    if (!root) {
      return { issues: ["diagram role=img not found"], rootText: "", ariaLabel: "", svgCount: 0 };
    }
    const rootRect = root.getBoundingClientRect();
    if (rootRect.width <= 0 || rootRect.height <= 0) {
      issues.push(`diagram has a zero bounding box: ${rootRect.width}x${rootRect.height}`);
    }
    if (rootRect.left < -1 || rootRect.right > doc.clientWidth + 1) {
      issues.push(`diagram extends past viewport: left=${rootRect.left}, right=${rootRect.right}, viewport=${doc.clientWidth}`);
    }
    const parentRect = root.parentElement?.getBoundingClientRect();
    if (
      parentRect &&
      (rootRect.left < parentRect.left - 1 ||
        rootRect.right > parentRect.right + 1 ||
        rootRect.top < parentRect.top - 1 ||
        rootRect.bottom > parentRect.bottom + 1)
    ) {
      issues.push("diagram extends outside its container");
    }
    if (root.scrollWidth > root.clientWidth + 1) {
      issues.push(`diagram content overflows horizontally: scrollWidth=${root.scrollWidth}, clientWidth=${root.clientWidth}`);
    }

    const svgs: SVGSVGElement[] = [];
    if (root instanceof SVGSVGElement) svgs.push(root);
    svgs.push(...Array.from(root.querySelectorAll("svg")));
    for (const svg of svgs) {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        issues.push(`svg has a zero bounding box: ${rect.width}x${rect.height}`);
      }
      const svgParentRect = svg.parentElement?.getBoundingClientRect();
      if (
        svgParentRect &&
        (rect.left < svgParentRect.left - 1 ||
          rect.right > svgParentRect.right + 1 ||
          rect.top < svgParentRect.top - 1 ||
          rect.bottom > svgParentRect.bottom + 1)
      ) {
        issues.push("svg extends outside its container");
      }
      if (rect.left < -1 || rect.right > doc.clientWidth + 1) {
        issues.push(`svg extends past viewport: left=${rect.left}, right=${rect.right}, viewport=${doc.clientWidth}`);
      }
      if (svg.scrollWidth > svg.clientWidth + 1 || svg.scrollHeight > svg.clientHeight + 1) {
        issues.push("svg content overflows its box");
      }
      const viewBox = svg.viewBox?.baseVal;
      if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
        const textBoxes: Array<{ text: string; bbox: SVGRect }> = [];
        for (const text of Array.from(svg.querySelectorAll("text"))) {
          const content = text.textContent?.trim();
          if (!content) continue;
          const bbox = text.getBBox();
          if (
            bbox.x < viewBox.x - 0.5 ||
            bbox.y < viewBox.y - 0.5 ||
            bbox.x + bbox.width > viewBox.x + viewBox.width + 0.5 ||
            bbox.y + bbox.height > viewBox.y + viewBox.height + 0.5
          ) {
            issues.push(
              `text "${content}" bbox [${bbox.x.toFixed(1)}, ${bbox.y.toFixed(1)}, ${bbox.width.toFixed(1)}, ${bbox.height.toFixed(1)}] overflows viewBox [${viewBox.x}, ${viewBox.y}, ${viewBox.width}, ${viewBox.height}]`
            );
          }
          textBoxes.push({ text: content, bbox });
        }
        for (let i = 0; i < textBoxes.length; i += 1) {
          for (let j = i + 1; j < textBoxes.length; j += 1) {
            const a = textBoxes[i]!;
            const b = textBoxes[j]!;
            const overlapX = Math.min(a.bbox.x + a.bbox.width, b.bbox.x + b.bbox.width) - Math.max(a.bbox.x, b.bbox.x);
            const overlapY = Math.min(a.bbox.y + a.bbox.height, b.bbox.y + b.bbox.height) - Math.max(a.bbox.y, b.bbox.y);
            if (overlapX > 1.5 && overlapY > 1.5) {
              issues.push(
                `text "${a.text}" overlaps "${b.text}" (${overlapX.toFixed(1)}×${overlapY.toFixed(1)} SVG units)`
              );
            }
          }
        }
      }
    }

    if (svgs.length === 0) {
      for (const child of Array.from(root.querySelectorAll<HTMLElement>("span, div"))) {
        if (!child.textContent?.trim()) continue;
        const rect = child.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1) {
          issues.push(`bar model text extends outside its diagram container: "${child.textContent.trim()}"`);
        }
      }
    }

    return {
      issues,
      rootText: root.textContent ?? "",
      ariaLabel: root.getAttribute("aria-label") ?? "",
      svgCount: svgs.length,
    };
  });
}

for (const locale of LOCALES) {
  for (const viewport of VIEWPORTS) {
    test(`${locale} @ ${viewport.width}px: SVG diagrams fit, stay localized, and leak no answers`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await mockStudentSession(page, locale);
      await mockDailyOrbit(page, locale);
      await page.goto(`/${locale}/daily-orbit`);

      const solutionHeadings = locale === "en" ? ["Worked Solution"] : ["Langkah Pembahasan"];
      const correctBanners =
        locale === "en" ? ["STAR SHOT! THAT'S RIGHT!"] : ["HEBAT! JAWABANMU BENAR!"];

      for (let i = 0; i < FIXTURES.length; i += 1) {
        const fixture = FIXTURES[i]!;
        if (i > 0) {
          await page.getByRole("button", { name: new RegExp(`^${locale === "en" ? "Question" : "Soal"} ${i + 1},`) }).press("Enter");
        }

        await expect(page.locator("main")).toContainText(fixture.stem[locale]);
        await expect(page.locator("main svg[role='img'], main div[role='img']")).toHaveAttribute(
          "aria-label",
          new RegExp(
            fixture.aria[locale].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          )
        );

        const metrics = await inspectDiagram(page);
        if (fixture.code === "PL-CUR-G2-073" || fixture.code === "PL-CUR-G6-228") {
          const widths = await page.locator("main div[role='img'] [style*='width']").evaluateAll(
            bars => bars.map(bar => bar.getBoundingClientRect().width)
          );
          expect(widths).toHaveLength(3);
          expect(Math.abs(widths[0]! + widths[1]! - widths[2]!)).toBeLessThan(1);
        }
        expect.soft(metrics.issues, `${fixture.code} @ ${viewport.width}px (${locale})`).toEqual([]);
        expect(metrics.svgCount, `${fixture.code} svg count`).toBe(fixture.hasSvg ? 1 : 0);
        expect(metrics.ariaLabel).not.toContain("diagram.");
        expect(metrics.ariaLabel).not.toContain("{{");
        for (const pattern of fixture.forbidden) {
          expect(metrics.rootText, `${fixture.code} diagram text leaked ${pattern}`).not.toMatch(pattern);
          expect(metrics.ariaLabel, `${fixture.code} aria-label leaked ${pattern}`).not.toMatch(pattern);
        }

        const mainText = await page.locator("main").innerText();
        for (const heading of [...solutionHeadings, ...correctBanners]) {
          expect(mainText, `${fixture.code} disclosed solution/banner`).not.toContain(heading);
        }
      }
    });
  }
}
