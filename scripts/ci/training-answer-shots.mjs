/**
 * Galaxy Training for the visual preview: the answers of a question with two boxes after a wrong try, the session
 * review with every kind of answer, and a question that was already answered on another device.
 */

const LABELS = {
  en: { resume: "Continue", submit: "Submit Answer", review: "Review Session", whole: "Whole", numerator: "Numerator", denominator: "Denominator" },
  id: { resume: "Lanjutkan", submit: "Kirim Jawaban", review: "Tinjau Sesi", whole: "Bulat", numerator: "Pembilang", denominator: "Penyebut" },
};

const QUESTIONS = [
  {
    inputType: "multi_numeric",
    parts: ["whole", "numerator"],
    en: "Convert 21/8 to a mixed number (whole number and remaining numerator over 8).",
    id: "Ubah 21/8 menjadi bilangan campuran (bilangan bulat dan pembilang sisa per 8).",
    // The server sends the keys in alphabetical order.
    mine: { numerator: "4", whole: "2" },
    correct: { numerator: "5", whole: "2" },
    step: "21 ÷ 8 = 2 R 5 → 2 5/8",
  },
  {
    inputType: "fraction",
    parts: ["numerator", "denominator"],
    en: "What fraction of the bar is shaded?",
    id: "Berapa bagian batang yang diarsir?",
    diagram: { type: "fraction_bar", params: { numerator: 5, denominator: 8 } },
    mine: { denominator: "5", numerator: "3" },
    correct: { denominator: "8", numerator: "5" },
    step: "5/8",
  },
  {
    inputType: "mcq",
    options: ["47", "48", "51"].map((label, i) => ({ key: "ABC"[i], label })),
    en: "Which number is even?",
    id: "Bilangan manakah yang genap?",
    mine: { choice: "A" },
    correct: { choice: "B" },
    step: "48 = 2 × 24",
  },
];

function question(index, locale) {
  const { inputType, parts, options, diagram, [locale]: stem } = QUESTIONS[index];
  return {
    id: `visual-training-${index + 1}`,
    templateCode: `visual_training_${index + 1}`,
    seed: index + 1,
    grade: 4,
    skillCode: "visual-fractions",
    skillName: locale === "id" ? "Pecahan" : "Fractions",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 3,
    inputType,
    locale,
    stem,
    ttsText: stem,
    hints: [],
    parts: parts?.map((key) => ({ key, label: LABELS[locale][key] })),
    options,
    diagram,
  };
}

const solution = ({ correct, step }) => ({ correctAnswers: correct, steps: [{ text: step }] });

const press = (page, name) => page.locator("main").getByRole("button", { name }).first().click();

async function answerFirst(page, shotInfo) {
  const { resume, submit } = LABELS[shotInfo.locale];
  await press(page, resume);
  for (const [key, value] of Object.entries(shotInfo.typed ?? QUESTIONS[0].mine)) {
    await page.locator(`#ans-${key}`).fill(value);
  }
  await press(page, submit);
  const step = page.getByText(QUESTIONS[0].step);
  await step.waitFor({ state: "visible" });
  await step.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await page.evaluate(() => window.scrollBy(0, 120));
}

async function openReview(page, shotInfo) {
  await answerFirst(page, shotInfo);
  await press(page, LABELS[shotInfo.locale].review);
  const stem = page.getByText(QUESTIONS[0][shotInfo.locale]);
  await stem.waitFor({ state: "visible" });
  await stem.evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 220));
}

async function answerTwice(page, shotInfo) {
  await answerFirst(page, shotInfo);
  await page.locator("#ans-whole").evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 140));
}

const shot = (name, locale, viewport, steps, extra) => ({
  id: `${locale}-training-${name}-${viewport}`,
  route: `/${locale}/training`,
  locale,
  viewport,
  authenticated: true,
  student: { grade: 4 },
  readyText: LABELS[locale].resume,
  trainingAnswers: true,
  steps,
  ...extra,
});

export const TRAINING_ANSWER_SHOTS = [
  ...["mobile", "tablet", "desktop"].map((v) => shot("feedback", "id", v, answerFirst)),
  ...["mobile", "tablet", "desktop"].map((v) => shot("review", "id", v, openReview)),
  shot("review", "en", "mobile", openReview),
  // The child sends the right answer, but answered wrongly before on another device.
  shot("second-answer", "id", "mobile", answerTwice, { typed: QUESTIONS[0].correct, alreadyAnswered: true }),
];

export function trainingAnswerFixture(pathname, shotInfo) {
  if (!shotInfo.trainingAnswers) return null;
  const { locale } = shotInfo;
  const questions = QUESTIONS.map((_, i) => question(i, locale));
  const totals = { sessionId: "visual-session", skillCode: "visual-fractions", skillName: questions[0].skillName, correct: 0, starsEarned: 0 };
  switch (pathname) {
    case "/api/v1/training/curricula":
      return { curricula: [{ code: "SINGAPORE_MOE", name: "Singapore Math", description: "", skillCount: 0 }] };
    case "/api/v1/training/skills":
      return { skills: [] };
    case "/api/v1/training/sessions/active":
      return { ...totals, questions, answered: 2, answeredIndexes: [2, 3] };
    case "/api/v1/training/sessions/submit":
      return {
        result: { isCorrect: false, correctAnswers: QUESTIONS[0].correct, workedSolution: solution(QUESTIONS[0]) },
        session: { ...totals, answered: 3, answeredIndexes: [1, 2, 3] },
        alreadyAnswered: Boolean(shotInfo.alreadyAnswered),
        submittedAnswer: shotInfo.alreadyAnswered ? QUESTIONS[0].mine : undefined,
      };
    case "/api/v1/training/sessions/visual-session/review":
      return {
        ...totals,
        answered: 3,
        totalQuestions: 3,
        bookmarkedIndexes: [],
        items: questions.map((q, i) => ({
          questionIndex: i + 1,
          question: q,
          bookmarked: false,
          answered: true,
          isCorrect: false,
          submittedAnswer: QUESTIONS[i].mine,
          workedSolution: solution(QUESTIONS[i]),
        })),
      };
    default:
      return null;
  }
}
