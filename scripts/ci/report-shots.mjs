/**
 * Progress report for the visual preview: the highest score report, the printed card, and the skill that
 * "Practice Now" opens. The numbers follow issue #203: practised skills without a full 10-question session.
 */

const TEXT = {
  en: {
    addSub: "Addition & Subtraction",
    numbers: "Numbers to 10",
    money: "Measurement & Money",
    names: ["Addition within 20", "Subtraction within 20", "Ordinal Positions", "Number Bonds to 10", "Counting Coins", "Telling Time"],
    highScore: "High Score Report",
    practice: "Practice Now",
    print: "Print / Save PDF Report Card",
  },
  id: {
    addSub: "Penjumlahan & Pengurangan",
    numbers: "Bilangan sampai 10",
    money: "Pengukuran & Uang",
    names: ["Penjumlahan sampai 20", "Pengurangan sampai 20", "Urutan Posisi", "Pasangan Bilangan 10", "Menghitung Total Koin", "Membaca Jam"],
    highScore: "Laporan Skor Tertinggi",
    practice: "Latih Sekarang",
    print: "Cetak / Simpan PDF Rapor",
  },
};

function makeSkills(locale) {
  const text = TEXT[locale];
  const skill = (index, code, topicCode, topicName, [correct, attempts], best) => {
    const pct = attempts ? Math.floor((correct * 100) / attempts) : 0;
    return {
      code,
      name: text.names[index],
      grade: 1,
      topicCode,
      topicName,
      curricula: ["SINGAPORE_MOE", "KURIKULUM_MERDEKA"],
      category: "CORE",
      difficulty: 1,
      templateCode: `visual_${index}`,
      nationalAvgPct: null,
      attemptsCount: attempts,
      correctCount: correct,
      proficiencyPct: pct,
      proficiencyTier: attempts < 10 ? "INCOMPLETE" : pct >= 80 ? "MASTERY" : pct >= 60 ? "COMPETENT" : "BEGINNING",
      bestSessionScore: best ?? 0,
      bestStars: (best ?? 0) >= 9 ? 3 : (best ?? 0) >= 6 ? 2 : (best ?? 0) >= 4 ? 1 : 0,
      hasFullSession: best !== undefined,
    };
  };
  return [
    skill(2, "num-ordinal-position", "g1-numbers-10", text.numbers, [2, 5]),
    skill(3, "num-bonds-10", "g1-numbers-10", text.numbers, [0, 0]),
    skill(0, "num-add-within-20", "g1-add-sub", text.addSub, [12, 14]),
    skill(1, "num-sub-within-20", "g1-add-sub", text.addSub, [0, 10], 0),
    skill(4, "measure-money-coins", "g1-measurement", text.money, [0, 2]),
    skill(5, "measure-clock-oclock-half", "g1-measurement", text.money, [0, 0]),
  ];
}

function makeCard(locale, skills) {
  const byCode = (code) => skills.find((sk) => sk.code === code);
  const advice = ["num-sub-within-20", "measure-money-coins", "num-ordinal-position"];
  const lesson = (code) => {
    const sk = byCode(code);
    return {
      lessonCode: `visual-${code}`,
      title: sk.name,
      topicCode: sk.topicCode,
      topicTitle: sk.topicName,
      grade: 1,
      skillCode: code,
      skillName: sk.name,
      proficiencyTier: sk.proficiencyTier,
      proficiencyPct: sk.proficiencyPct,
      completionPct: 0,
      scrollEarned: false,
    };
  };
  return {
    generatedAt: "2026-01-15T03:00:00Z",
    locale,
    curriculum: "ALL",
    grade: 1,
    studentName: "Alya P.",
    timezone: "Asia/Jakarta",
    localDate: "2026-01-15",
    masteryCount: 1,
    competentCount: 0,
    beginningCount: 1,
    incompleteCount: 4,
    totalSkills: 6,
    attemptedSkills: 4,
    // Four of the five skills needed for a total, so the card says what is missing.
    overallProficiencyPct: 31,
    overallCorrectPct: 0,
    hasOverall: false,
    answeredQuestions: skills.reduce((sum, sk) => sum + sk.attemptsCount, 0),
    correctAnswers: skills.reduce((sum, sk) => sum + sk.correctCount, 0),
    skillsUntilOverall: 1,
    answersUntilOverall: 0,
    weeklyConsistency: { windowDays: 7, activeDays: 0, orbitCompletedDays: 0, frozenDays: 0, hasRecordedHistory: false, days: [] },
    streak: { currentStreak: 0, longestStreak: 0, cryoShields: 0, maxCryoShields: 3, todayCorrectCount: 0, dailyMilestoneTarget: 5, hasRecord: false },
    strengths: [byCode("num-add-within-20")],
    // Skills with fewer than 5 answers are early data, not a focus area.
    focusAreas: advice.map(byCode).filter((sk) => sk.attemptsCount >= 5),
    recommendedLessons: [...advice, "num-bonds-10", "measure-clock-oclock-half"].map(lesson),
    skills,
  };
}

async function openHighScore(page, shotInfo) {
  await page.getByRole("button", { name: TEXT[shotInfo.locale].highScore }).click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
}

async function openLastSkill(page, shotInfo) {
  await page.getByRole("link", { name: TEXT[shotInfo.locale].practice }).last().click();
  await page.waitForURL("**/training**");
  // The base build opens the page at the top, without a highlighted skill.
  await page.locator('[data-focused-skill="true"]').waitFor({ state: "visible", timeout: 6_000 }).catch(() => {});
  await page.waitForTimeout(1_000);
}

// The card has no <main>, so every card shot starts on the report and follows its link.
async function openCard(page, shotInfo) {
  await page.getByRole("link", { name: TEXT[shotInfo.locale].print }).click();
  await page.locator("article").waitFor({ state: "visible" });
}

async function showAdvice(page, shotInfo) {
  await openCard(page, shotInfo);
  await page.locator("ol").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
}

async function showScores(page, shotInfo) {
  await openCard(page, shotInfo);
  await page.locator("table").last().evaluate((el) => el.scrollIntoView({ block: "end" }));
}

const shot = (id, locale, viewport, extra) => ({
  id: `${locale}-report-${id}-${viewport}`,
  route: `/${locale}/report`,
  locale,
  viewport,
  authenticated: true,
  student: { grade: 1 },
  readyText: TEXT[locale].names[4],
  reportSkills: makeSkills(locale),
  ...extra,
});

export const REPORT_SHOTS = [
  shot("high-score", "id", "mobile", { steps: openHighScore }),
  shot("high-score", "en", "tablet", { steps: openHighScore }),
  shot("skills", "id", "mobile"),
  shot("practice-now", "id", "mobile", { steps: openLastSkill }),
  shot("practice-now", "en", "desktop", { steps: openLastSkill }),
  shot("card-advice", "id", "tablet", { steps: showAdvice }),
  shot("card-advice", "id", "mobile", { steps: showAdvice }),
  shot("card-scores", "id", "tablet", { steps: showScores }),
];

export function reportFixture(pathname, shotInfo) {
  const skills = shotInfo.reportSkills;
  if (!skills) return null;
  const studentId = "visual-student-1";
  const tier = (from, to) => skills.filter((sk) => sk.hasFullSession && sk.bestSessionScore >= from && sk.bestSessionScore <= to);
  const count = (name) => skills.filter((sk) => sk.proficiencyTier === name).length;
  switch (pathname) {
    case "/api/v1/reports/proficiency":
      return {
        studentId,
        masteryCount: count("MASTERY"),
        competentCount: count("COMPETENT"),
        beginningCount: count("BEGINNING"),
        incompleteCount: count("INCOMPLETE"),
        skills,
      };
    case "/api/v1/reports/high-score":
      return {
        studentId,
        tier9To10: tier(9, 10),
        tier6To8: tier(6, 8),
        tier4To5: tier(4, 5),
        tier1To3: tier(0, 3),
        practiced: skills.filter((sk) => !sk.hasFullSession && sk.attemptsCount > 0),
        unplayed: skills.filter((sk) => sk.attemptsCount === 0),
      };
    case "/api/v1/reports/report-card":
      return makeCard(shotInfo.locale, skills);
    case "/api/v1/training/skills":
      return { skills };
    case "/api/v1/training/curricula":
      return {
        curricula: [
          { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "", skillCount: skills.length },
          { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka", description: "", skillCount: skills.length },
        ],
      };
    case "/api/v1/training/review-queue":
      return { localDate: "2026-01-15", timezone: "Asia/Jakarta", dueCount: 0, skills: [] };
    case "/api/v1/training/weekly-goal":
      return {
        weekStartDate: "2026-01-12",
        weekEndDate: "2026-01-18",
        localDate: "2026-01-15",
        timezone: "Asia/Jakarta",
        goalType: "QUESTIONS",
        targetValue: 30,
        currentValue: 12,
        progressPct: 40,
        isCompleted: false,
        questionsSolvedThisWeek: 12,
        activeDaysThisWeek: 2,
        dailyOrbitQuestions: 12,
        trainingQuestions: 0,
        speedDrillQuestions: 0,
        updatedByRole: "STUDENT",
      };
    case "/api/v1/academy/topics":
      return { topics: [] };
    default:
      return null;
  }
}
