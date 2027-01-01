import type { components } from "./schema";

export type Role =
  | "STUDENT"
  | "PARENT"
  | "TEACHER"
  | "SCHOOL_ADMIN"
  | "ADMIN"
  | "CONTENT_EDITOR";

export type ThemeId =
  | "twilight"
  | "berry"
  | "aurora"
  | "deep-space"
  | "cloud-sky"
  | "cotton-candy";

export interface Principal {
  id: string;
  role: Role;
  displayName: string;
  grade?: number;
  preferredLocale: "en" | "id";
  preferredTheme?: ThemeId;
  timezone: string;
  otpEnabled?: boolean;
  avatarItemId?: string;
  totalSp?: number;
  astroCoins?: number;
  pilotLevel?: number;
  currentStreak?: number;
  schoolName?: string;
  schoolManaged?: boolean;
  activeCurricula?: string[];
  /** True once the student has practiced anything, with or without Star Points. */
  hasActivity?: boolean;
  profileCheckedAt?: string | null;
  /** Set while the student postponed the profile check. */
  profileCheckLaterUntil?: string | null;
  onboardingCompletedAt?: string | null;
  sessionLocked?: boolean;
  reauthExpiresAt?: string | null;
  /** Set for a parent who has not accepted the current privacy notice. */
  privacyConsentRequired?: boolean;
}

export interface LiveFeedItem {
  id: string;
  maskedName: string;
  grade: number;
  avatarId: string;
  points: number;
  source: "DAILY_ORBIT" | "STAR_DUELS" | "SUNDAY_METEOR" | "SUPER_NOVA" | "PRACTICE";
  submittedAt: string;
}

export interface InputPart {
  key: string;
  label?: string;
  prefix?: string;
  suffix?: string;
}

export interface MCQOption {
  key: string;
  label: string;
}

export interface DiagramSpec {
  type: string;
  params: Record<string, unknown>;
}

export interface SolutionStep {
  text: string;
  diagram?: DiagramSpec;
}

export interface RenderedQuestion {
  id: string;
  templateCode: string;
  seed: number;
  grade: number;
  skillCode: string;
  skillName: string;
  curriculumCode: string;
  difficulty: number;
  heuristicCode?: string;
  heuristicName?: string;
  inputType: "single_numeric" | "multi_numeric" | "short_text" | "mcq" | "fraction";
  locale: string;
  stem: string;
  ttsText: string;
  hints: string[];
  stagedHints?: string[];
  parts?: InputPart[];
  options?: MCQOption[];
  diagram?: DiagramSpec;
  videoTutorialId?: string;
}

export interface WorkedSolution {
  correctAnswers: Record<string, string>;
  steps: SolutionStep[];
}

export interface Mistake {
  id: string;
  source:
    | "training"
    | "academy"
    | "assignments"
    | "daily-orbit"
    | "super-warp"
    | "star-duels"
    | "astro-quiz";
  topic: string;
  status: "open" | "mastered";
  revision: number;
  streak: number;
  wrongCount: number;
  lastAttemptAt: string;
  question: RenderedQuestion;
  lesson?: string;
  /** False after a right answer, until the student's next local day. Missing on an older API. */
  due?: boolean;
}

/** `question` is what the next try asks; it is missing on an older API. */
export interface MistakeRetry
  extends Pick<Mistake, "status" | "revision" | "streak" | "wrongCount" | "due">,
    Partial<Pick<Mistake, "question">> {
  result: GradeResult;
}

export interface GradeResult {
  isCorrect: boolean;
  correctAnswers: Record<string, string>;
  workedSolution: WorkedSolution;
}

/** One question of a finished game with the student's answer and the solution. */
export interface QuestionReview {
  index: number;
  question: RenderedQuestion;
  /** False when a box was left empty. */
  answered: boolean;
  isCorrect: boolean;
  submittedAnswer?: Record<string, string>;
  workedSolution: WorkedSolution;
}

export type DailyOrbitTier = "ELEMENTARY" | "INTERMEDIATE" | "ADVANCED" | "MASTER";

export interface DailyOrbitSlot {
  index: number;
  stageName: string;
  nodeShape: "circle" | "hexagon" | "star";
  rewardSp: number;
  replacementOptions?: Partial<Record<"easier" | "harder" | "topic", number>>;
  replacementTokens?: Partial<Record<"easier" | "harder" | "topic", string>>;
  status: "PENDING" | "CORRECT" | "WRONG" | "SKIPPED";
  earnedSp: number;
  question: RenderedQuestion;
  submittedAnswer?: Record<string, string>;
  workedSolution?: WorkedSolution;
}

export interface DailyOrbitPlacementAnswer {
  questionId: string;
  answers: Record<string, string>;
}

export interface DailyOrbitPlacementResult {
  correct: number;
  session: DailyOrbitSession;
}

export interface DailyOrbitSession {
  placementAvailable?: boolean;
  localDate: string;
  isOpen: boolean;
  windowNotice?: string;
  /** While closed: date and time (HH:MM) of the next opening in the student's timezone. */
  nextOpenDate?: string;
  nextOpenTime?: string;
  tier: DailyOrbitTier;
  unlockedTiers: DailyOrbitTier[];
  activeCurricula: string[];
  /** True when questions from the grade's other curricula were added to the active ones. */
  curriculaFilled?: boolean;
  changeQuestionUsed: number;
  changeQuestionLimit: number;
  correctCount: number;
  completedCount: number;
  totalSpEarned: number;
  completionBonusAwarded: boolean;
  todaySpBreakdown: {
    dailyOrbit: number;
    starDuels: number;
    sundayMeteor: number;
    totalToday: number;
  };
  slots: DailyOrbitSlot[];
}

export interface StreakStatus {
  currentStreak: number;
  longestStreak: number;
  cryoShields: number;
  maxCryoShields: number;
  novaPetStage: number;
  todayCorrectCount: number;
  dailyMilestoneTarget: number;
  lastCompletedDate?: string;
  reminderEnabled: boolean;
  reminderTimeLocal?: string;
}

export interface StreakCalendarDay {
  date: string;
  status: "COMPLETED" | "FROZEN" | "MISSED";
}

export interface CurriculumSummary {
  code: string;
  name: string;
  description: string;
  skillCount: number;
}

export interface SkillView {
  code: string;
  name: string;
  grade: number;
  topicCode?: string;
  topicName?: string;
  curricula: string[];
  category: string;
  difficulty: number;
  heuristicCode?: string;
  ageBand?: string;
  templateCode: string;
  nationalAvgPct: number | null;
  attemptsCount: number;
  correctCount: number;
  proficiencyPct: number;
  proficiencyTier: "INCOMPLETE" | "BEGINNING" | "COMPETENT" | "MASTERY";
  bestSessionScore: number;
  bestStars: number;
  /** True once a 10-question session was finished, so a best score of 0 is a real result. */
  hasFullSession?: boolean;
}

export interface HOTSQuadrant {
  code: string;
  name: string;
  heuristics: Array<{
    code: string;
    name: string;
    skillCount: number;
    skills: SkillView[];
  }>;
}

export type DifficultyFilter = "all" | "easy" | "medium" | "hard" | "challenge";

export type PracticeRecommendationReason =
  | "NEW_LEARNER"
  | "STRUGGLING_EASIER"
  | "STRUGGLING_SUPPORT"
  | "MASTERED_HARDER"
  | "MASTERED_STAY"
  | "EXPLICIT_FILTER"
  | "NORMAL_LEVEL"
  | "SINGLE_LEVEL";

export interface PracticeRecommendation {
  reason: PracticeRecommendationReason;
  difficulty: number;
  adjusted: boolean;
  tutorialHint: boolean;
  tutorialLessonCode?: string;
}

export interface PracticeSession {
  sessionId: string;
  skillCode: string;
  skillName: string;
  questions: RenderedQuestion[];
  answered: number;
  correct: number;
  starsEarned: number;
  bookmarkedIndexes?: number[];
  answeredIndexes?: number[];
  recommendation?: PracticeRecommendation;
}

export type PracticeSessionProgress = Pick<
  PracticeSession,
  "sessionId" | "skillCode" | "answered" | "answeredIndexes" | "correct" | "starsEarned" | "bookmarkedIndexes"
>;

export interface BookmarkResponse {
  sessionId: string;
  questionIndex: number;
  bookmarked: boolean;
  bookmarkedIndexes: number[];
}

export interface PracticeReviewItem {
  questionIndex: number;
  question: RenderedQuestion;
  bookmarked: boolean;
  answered: boolean;
  isCorrect?: boolean;
  submittedAnswer?: Record<string, string>;
  workedSolution?: WorkedSolution;
}

export interface PracticeReviewView {
  sessionId: string;
  skillCode: string;
  skillName: string;
  answered: number;
  correct: number;
  starsEarned: number;
  totalQuestions: number;
  bookmarkedIndexes: number[];
  items: PracticeReviewItem[];
}

export interface SpeedDrillReviewItem {
  questionIndex: number;
  question: RenderedQuestion;
  bookmarked: boolean;
  answered: boolean;
  isCorrect?: boolean;
  submittedAnswer?: Record<string, string>;
  workedSolution?: WorkedSolution;
}

export interface SpeedDrillView {
  drillId: string;
  grade: number;
  curriculum: string;
  difficultyFilter: DifficultyFilter;
  skillCode?: string;
  status: "ACTIVE" | "PAUSED" | "COMPLETED" | "EXPIRED";
  durationSec: 120 | 300;
  remainingSec: number;
  elapsedSec: number;
  serverNow: string;
  startedAt: string;
  deadlineAt: string;
  pausedAt?: string;
  submittedAt?: string;
  pauseCount: number;
  maxPauses: number;
  totalQuestions: number;
  totalAnswered: number;
  correctCount: number;
  accuracyPct: number;
  questionsPerMin: number;
  answeredIndexes: number[];
  correctIndexes: number[];
  bookmarkedIndexes: number[];
  questions: RenderedQuestion[];
  reviewItems?: SpeedDrillReviewItem[];
}

export interface SpeedDrillAnswerResponse {
  drillId: string;
  questionIndex: number;
  isCorrect: boolean;
  correctAnswers: Record<string, string>;
  status: string;
  remainingSec: number;
  serverNow: string;
  totalAnswered: number;
  correctCount: number;
}

export interface WeeklyGoalDayEntry {
  date: string;
  questionsSolved: number;
  active: boolean;
}

export interface WeeklyGoalView {
  weekStartDate: string;
  weekEndDate: string;
  localDate: string;
  timezone: string;
  goalType: "QUESTIONS" | "ACTIVE_DAYS";
  targetValue: number;
  currentValue: number;
  progressPct: number;
  isCompleted: boolean;
  questionsSolvedThisWeek: number;
  activeDaysThisWeek: number;
  dailyOrbitQuestions: number;
  trainingQuestions: number;
  speedDrillQuestions: number;
  updatedByRole: string;
  updatedAt?: string;
  days: WeeklyGoalDayEntry[];
}

export interface OpenMistakeReference {
  id: string;
  wrongCount?: number;
  lastAttemptAt?: string;
}

export interface DueReviewSkill {
  skillCode: string;
  skillName: string;
  grade: number;
  topicCode: string;
  topicName: string;
  nextReviewDate: string;
  intervalDays: number;
  successStreak: number;
  overdueDays: number;
  lessonCode?: string;
  openMistakeRefs: OpenMistakeReference[];
}

export interface ReviewQueueView {
  localDate: string;
  timezone: string;
  dueCount: number;
  skills: DueReviewSkill[];
}

export interface ProficiencyReport {
  studentId?: string;
  masteryCount: number;
  competentCount: number;
  beginningCount: number;
  incompleteCount: number;
  skills: SkillView[];
}

export interface HighScoreReport {
  studentId?: string;
  tier9To10: SkillView[];
  tier6To8: SkillView[];
  tier4To5: SkillView[];
  /** Best full session of 0 to 3 correct. */
  tier1To3: SkillView[];
  /** Skills with answers but no finished 10-question session. */
  practiced?: SkillView[];
  unplayed: SkillView[];
}

export interface WeeklyDayEntry {
  date: string;
  status: string;
  orbitCompleted: boolean;
}

export interface WeeklyConsistency {
  windowDays: number;
  activeDays: number;
  orbitCompletedDays: number;
  frozenDays: number;
  hasRecordedHistory: boolean;
  days: WeeklyDayEntry[];
}

export interface StreakSnapshot {
  currentStreak: number;
  longestStreak: number;
  cryoShields: number;
  maxCryoShields: number;
  todayCorrectCount: number;
  dailyMilestoneTarget: number;
  hasRecord: boolean;
}

export interface RecommendedLesson {
  lessonCode: string;
  title: string;
  topicCode: string;
  topicTitle: string;
  grade: number;
  skillCode: string;
  skillName: string;
  proficiencyTier: string;
  proficiencyPct: number;
  completionPct: number;
  scrollEarned: boolean;
}

export interface StudentReportCard {
  generatedAt: string;
  locale: string;
  curriculum: string;
  grade: number;
  studentName: string;
  schoolName?: string;
  timezone: string;
  localDate: string;
  masteryCount: number;
  competentCount: number;
  beginningCount: number;
  incompleteCount: number;
  totalSkills: number;
  attemptedSkills: number;
  /** @deprecated Average over practiced skills, for web apps from before #304. */
  overallProficiencyPct: number;
  /** Correct answers out of all counted answers. Only meaningful when `hasOverall` is true. */
  overallCorrectPct?: number;
  hasOverall?: boolean;
  answeredQuestions?: number;
  correctAnswers?: number;
  skillsUntilOverall?: number;
  answersUntilOverall?: number;
  weeklyConsistency: WeeklyConsistency;
  streak: StreakSnapshot;
  strengths: SkillView[];
  focusAreas: SkillView[];
  recommendedLessons: RecommendedLesson[];
  skills: SkillView[];
}

export interface ClassStudentReportRow {
  maskedName: string;
  grade: number;
  alumni: boolean;
  starPoints: number;
  currentStreak: number;
  weeklyActiveDays: number;
  attemptedSkills: number;
  masteryCount: number;
  competentCount: number;
  beginningCount: number;
  avgMasteryPct: number;
}

export interface ClassReportSummary {
  activeStudents: number;
  alumniStudents: number;
  attemptedStudents: number;
  totalSkillCells: number;
  attemptedSkillCells: number;
  avgMasteryPct: number;
  avgWeeklyActiveDays: number;
  hasWeeklyHistory: boolean;
  totalFocusTopics: number;
}

export interface ClassReportCard {
  generatedAt: string;
  locale: string;
  schoolName: string;
  className: string;
  grade: number;
  academicYear: number;
  timezone: string;
  localDate: string;
  summary: ClassReportSummary;
  students: ClassStudentReportRow[];
  heatmap: TopicHeatmapCell[];
  strengthTopics: TopicHeatmapCell[];
  focusTopics: TopicHeatmapCell[];
  recommendedLessons: RecommendedLesson[];
}

export interface CsvDownloadResult {
  blob: Blob;
  filename: string;
}

export type ParentActivityKind =
  | "PICTURE_GRAPH"
  | "DATA_CHART"
  | "AVERAGE"
  | "LENGTH"
  | "MASS_VOLUME"
  | "TIME"
  | "MONEY"
  | "AREA_PERIMETER"
  | "NUMBER_SENSE"
  | "ARITHMETIC"
  | "FRACTIONS"
  | "DECIMALS_PERCENT"
  | "GENERIC";

export type ParentPriorityReason = "WEAK_BEGINNING" | "SPARSE_EVIDENCE" | "NEEDS_REINFORCE";

export type ParentInsightsStatus =
  | "NO_HISTORY"
  | "SPARSE_EVIDENCE"
  | "NEEDS_SUPPORT"
  | "ALL_MASTERED";

export interface PrioritySkillInsight {
  skillCode: string;
  skillName: string;
  topicCode: string;
  topicName: string;
  grade: number;
  proficiencyTier: "INCOMPLETE" | "BEGINNING" | "COMPETENT" | "MASTERY";
  proficiencyPct: number | null;
  attemptsCount: number;
  correctCount: number;
  sampleTarget: number;
  lastPracticedAt?: string;
  priorityReason: ParentPriorityReason;
  explanationKey: string;
  explanation: string;
  activityKind: ParentActivityKind;
  activityKey: string;
  homeActivity: string;
  lessonCode?: string;
  lessonTitle?: string;
  lessonTopicTitle?: string;
  lessonGrade?: number;
}

export interface UnattemptedSkillPreview {
  skillCode: string;
  skillName: string;
  topicCode: string;
  topicName: string;
  grade: number;
  proficiencyPct: number | null;
  activityKind: ParentActivityKind;
  activityKey: string;
  homeActivity: string;
  lessonCode?: string;
  lessonTitle?: string;
  lessonTopicTitle?: string;
}

export interface ParentSkillInsights {
  studentId: string;
  studentName: string;
  grade: number;
  locale: string;
  curriculum: string;
  generatedAt: string;
  status: ParentInsightsStatus;
  attemptedSkillsCount: number;
  weakSkillsCount: number;
  sparseSkillsCount: number;
  masteredSkillsCount: number;
  unattemptedCount: number;
  prioritySkills: PrioritySkillInsight[];
  neverAttempted: UnattemptedSkillPreview[];
}

export interface AcademyLessonSummary {
  code: string;
  title: string;
  ageBand: string;
  completionPct: number;
  scrollEarned: boolean;
  skillCode: string;
  started?: boolean;
  completed?: boolean;
  nextStep?: "DO_LEARN" | "SELF_CHECK" | "COMPLETE" | string;
  nextQuestionIndex?: number;
}

export interface AcademyTopicSummary {
  code: string;
  grade: number;
  title: string;
  ageBand: string;
  scrollsEarned: number;
  totalScrolls: number;
  lessons: AcademyLessonSummary[];
}

export interface AcademyResume {
  lessonCode: string;
  topicCode: string;
  title: string;
  grade: number;
  ageBand: string;
  skillCode: string;
  nextStep: "DO_LEARN" | "SELF_CHECK" | "COMPLETE" | string;
  nextQuestionIndex?: number;
  completionPct: number;
  scrollEarned: boolean;
  updatedAt?: string;
}

export interface AcademyProgressSummary {
  lessonsTotal: number;
  lessonsStarted: number;
  lessonsCompleted: number;
  scrollsEarned: number;
  scrollsTotal: number;
  completionPct: number | null;
  hasEvidence: boolean;
}

export interface AcademySkillProgress {
  skillCode: string;
  skillName: string;
  grade: number;
  lessonsTotal: number;
  lessonsStarted: number;
  lessonsCompleted: number;
  scrollsEarned: number;
  scrollsTotal: number;
  completionPct: number | null;
  hasEvidence: boolean;
}

export interface AcademyTopicsResponse {
  topics: AcademyTopicSummary[];
  resume?: AcademyResume | null;
  progress?: AcademyProgressSummary;
  skillProgress?: AcademySkillProgress[];
}


export interface AcademyTeachingBody {
  objective: string;
  prerequisiteSkillCode?: string;
  prerequisite: string;
  concept: string;
  representations: Array<{
    kind: string;
    title: string;
    text: string;
    diagram?: DiagramSpec;
  }>;
  workedExamples: Array<{ prompt: string; steps: string[]; answer: string }>;
  misconception: { mistake: string; correction: string };
  tryIt: Array<{
    question: string;
    answer: string;
    accepted?: string[];
    hint: string;
    feedbackWrong: string;
  }>;
  talkPrompt: string;
  handsOn: string;
}

export interface AcademyLessonDetail {
  code: string;
  topicCode: string;
  title: string;
  ageBand: string;
  skillCode: string;
  storyVideoTitle: string;
  conceptVideoTitle: string;
  storyVideoUrl?: string;
  conceptVideoUrl?: string;
  storyCaptionsUrl?: string;
  conceptCaptionsUrl?: string;
  /** YouTube video IDs, played through the privacy-enhanced youtube-nocookie.com embed. */
  storyYoutubeId?: string;
  conceptYoutubeId?: string;
  completionPct: number;
  scrollEarned: boolean;
  /** Server-owned practice set identity; send with answers to reject stale submissions. */
  setId?: string;
  setVersion?: number;
  doAndLearn: Array<{
    index: number;
    question: RenderedQuestion;
    draftAnswer?: Record<string, string>;
    solved: boolean;
    lastWrong: boolean;
    assisted?: boolean;
    hintStage?: number;
    workedSolution?: WorkedSolution;
  }>;
  selfCheck: Array<{ key: string; label: string; checked: boolean }>;
  /** Present only for lessons with authored teaching content. */
  teachingBody?: AcademyTeachingBody;
}

export interface AcademyHintRevealResult {
  questionIndex: number;
  hintStage: number;
  totalStages: number;
  assisted: boolean;
  hint?: string;
}

export interface AstroQuizPaperSummary {
  code: string;
  grade: number;
  category: "ESSENTIAL" | "TOP_SCHOOL" | "HOTS";
  title: string;
  questionCount: number;
  status: "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED";
  bestScore: number;
  latestScore?: number;
  attemptCount?: number;
  weeklyDeadline: string;
}

export interface AstroQuizAttemptView {
  paperCode: string;
  title: string;
  grade: number;
  category: "ESSENTIAL" | "TOP_SCHOOL" | "HOTS";
  status: "IN_PROGRESS" | "SUBMITTED";
  attemptNumber?: number;
  elapsedSec: number;
  score: number;
  bestScore?: number;
  latestScore?: number;
  totalQuestions: number;
  supplyPodAwarded: boolean;
  supplyPodClaimedThisWeek: boolean;
  supplyPodRetryable: boolean;
  supplyPodPendingPaper?: string;
  questions: Array<{
    index: number;
    question: RenderedQuestion;
    draftAnswer?: Record<string, string>;
    isCorrect?: boolean;
    workedSolution?: WorkedSolution;
  }>;
}

export interface PrintablePaper {
  paperCode: string;
  title: string;
  grade: number;
  category: string;
  questions: RenderedQuestion[];
  /** Whether requesting includeKey=true will succeed (adults, or after this student submitted). */
  answerKeyAvailable: boolean;
  /** Present only when requested with includeKey=true and allowed. */
  answerKeys?: Array<Record<string, string>>;
}

export interface AssignmentSummary {
  id: string;
  title: string;
  assignedByRole: "SYSTEM" | "PARENT" | "TEACHER";
  assignedByName: string;
  academicYear: number;
  dueDate: string;
  status: "INCOMPLETE" | "COMPLETE";
  questionCount: number;
  completedCount: number;
  score: number;
  rewardAc: number;
}

export interface AssignmentDetail {
  summary: AssignmentSummary;
  questions: Array<{
    index: number;
    question: RenderedQuestion;
    submittedAnswer?: Record<string, string>;
    isCorrect?: boolean;
    workedSolution?: WorkedSolution;
  }>;
}

export interface RegisterChildPayload {
  firstName: string;
  loginId: string;
  password: string;
  grade: number;
}

export interface RegisterParentPayload {
  email: string;
  password: string;
  displayName: string;
  locale?: "en" | "id";
  timezone?: string;
  parentalConsentAccepted: boolean;
  privacyNoticeVersion: string;
  firstChild?: RegisterChildPayload;
}

export interface CreateChildPayload {
  firstName: string;
  loginId: string;
  password: string;
  grade: number;
  language?: "en" | "id";
  gender?: "MALE" | "FEMALE" | "UNSPECIFIED";
  birthday?: string;
  avatarItemId?: string;
  parentalConsentAccepted: boolean;
  privacyNoticeVersion: string;
  privacyNoticeLocale?: "en" | "id";
}

export interface ResetChildPasswordPayload {
  newPassword: string;
  otpCode?: string;
}

export interface ProfileCheckInput {
  schoolName?: string;
  grade?: number;
  preferredLocale?: "en" | "id";
  activeCurricula?: string[];
  completeOnboarding?: boolean;
}

export interface ProfileCheckResponse {
  studentId: string;
  schoolName: string;
  schoolManaged: boolean;
  grade: number;
  preferredLocale: "en" | "id";
  activeCurricula: string[];
  profileCheckedAt?: string | null;
  onboardingCompletedAt?: string | null;
  sessionLocked?: boolean;
  reauthExpiresAt?: string | null;
}

export interface ProfileBundle {
  parent: { name: string; maskedEmail: string; maskedPhone: string };
  child: {
    studentId: string;
    loginId?: string;
    firstName: string;
    grade: number;
    schoolId?: string;
    classroomId?: string;
    schoolName: string;
    selfReportedSchoolName?: string;
    schoolManaged?: boolean;
    isSchoolManaged?: boolean;
    nextPromotionDate: string;
    birthday: string;
    gender: string;
    avatarItemId: string;
    profileCheckedAt?: string | null;
    onboardingCompletedAt?: string | null;
  };
  settings: {
    otpEnabled: boolean;
    language: "en" | "id";
    dailyOrbitCurricula: string[];
    starDuelCurricula: string[];
    brainGalaxyDailyCapMin: number;
    brainGalaxyWindowStart: string;
    brainGalaxyWindowEnd: string;
    /** The hours that really apply, the same as in the game. */
    brainGalaxyOpenStart?: string;
    brainGalaxyOpenEnd?: string;
    brainGalaxyLimitedBySchool?: boolean;
    brainGalaxyAlwaysClosed?: boolean;
    subscriptionPlanName: string;
    subscriptionValidUntil: string;
    billingEnabled: boolean;
  };
}

export interface ParentChildOverview {
  child: ProfileBundle["child"];
  streakDays: number;
  cryoShields: number;
  masteryCount: number;
  competentCount: number;
  beginningCount: number;
  incompleteCount: number;
  focusSkills: SkillView[];
  strengthSkills: SkillView[];
}

export interface WeeklyDigestPreferences {
  enabled: boolean;
  channel: "email" | "whatsapp";
  locale: "en" | "id";
  dayOfWeek: number;
  hourLocal: number;
  timezone: string;
}

export interface UpdateWeeklyDigestPreferencesPayload {
  enabled?: boolean;
  channel?: "email" | "whatsapp";
  locale?: "en" | "id";
  dayOfWeek?: number;
  hourLocal?: number;
}

export interface UpdateChildSchoolGradePayload {
  schoolName?: string;
  grade?: number;
  otpCode?: string;
}

// Phase 3 DTOs
export interface DiffTarget {
  id: number;
  x: number;
  y: number;
  radius: number;
  found: boolean;
}

export interface SceneObject {
  id: string;
  kind: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  color: string;
  accent?: string;
}

export interface SuperSightSession {
  sessionId: string;
  puzzleId: string;
  title: string;
  foundCount: number;
  wrongCount: number;
  maxWrong: number;
  score: number;
  completed: boolean;
  /** Absent while the round is running. */
  endReason?: "completed" | "too_many_wrong" | "time_up" | "left";
  foundPoints: DiffTarget[];
  sceneA: SceneObject[];
  sceneB: SceneObject[];
  timeLimitSec: number;
}

export interface SuperNovaHubSummary {
  isOpen: boolean;
  windowNotice?: string;
  nextOpenAt?: string;
  weeklyDiamondScore: number;
  history: Array<{
    id: string;
    mode: "SUPER_SIGHT" | "SUPER_WARP";
    isPractice: boolean;
    score: number;
    recordedAt: string;
  }>;
  historyPage?: number;
  historyPages?: number;
  historyPageSize?: number;
}

export interface SuperWarpStart {
  sessionId: string;
  isPractice: boolean;
  durationSec: number;
  autoSkipSec: number;
  /** Missing on an API without server-side pauses: the sprint can't be paused then. */
  pausesLeft?: number;
  questions: Array<{ index: number; question: RenderedQuestion }>;
}

/** Server clock of a sprint, returned by pause and resume. */
export interface SuperWarpClock {
  sessionId: string;
  paused: boolean;
  remainingSec: number;
  pausesLeft: number;
}

export interface StoryChapterSummary {
  code: string;
  index: number;
  title: string;
  unlockCostAc: number;
  unlocked: boolean;
  lastPageRead: number;
  pageCount: number;
  completed: boolean;
}

export interface PlanetWorld {
  grade: number;
  code: string;
  name: string;
  accentColor: string;
  chapters: StoryChapterSummary[];
}

export interface StoryChapterViewer {
  planetCode: string;
  planetName: string;
  chapterCode: string;
  title: string;
  accentColor: string;
  lastPageRead: number;
  completed: boolean;
  pages: Array<{ page: number; sceneTheme: string; text: string }>;
}

export interface AstroBuddyConfig {
  bodyShape: "round" | "star" | "pear" | "cube";
  colorHex: string;
  hornsStyle: "antennae" | "cat_ears" | "comet_horns" | "halo";
  eyesStyle: "bright" | "starry" | "cyclops" | "visor";
  mouthStyle: "smile" | "grin" | "cat" | "whistle";
  adjective: string;
  fullName: string;
  avatarPackId: string;
  avatarItemId: string;
}

export interface AvatarPack {
  id: string;
  name: string;
  items: string[];
}

export interface ShowcaseEntry {
  rank: number;
  maskedName: string;
  grade: number;
  starPoints: number;
  buddy: AstroBuddyConfig;
}

export interface DailyBadgeCard {
  date: string;
  dayOfMonth: number;
  tier: number;
  tierCode: string;
  tierName: string;
  state: components["schemas"]["DailyBadgeCard"]["state"];
  category: string;
  triviaTitle: string;
  triviaFact: string;
  recoverCostAc: number;
}

export interface OpponentProfile {
  id: string;
  maskedName: string;
  grade: number;
  relation: "CLASSMATE" | "CREW" | "RANDOM";
  /** In the student's Star Crew; also set for a classmate. */
  crewmate?: boolean;
  buddyColor: string;
  buddyName: string;
  weeklySp: number;
}

export interface DuelRecord {
  rewardPending?: boolean;
  scoreUnavailable?: boolean;
  id: string;
  mode: "CLASSMATE" | "CREW" | "RANDOM";
  direction: "OUTGOING" | "INCOMING";
  opponent: OpponentProfile;
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED";
  outcome?: "WIN" | "DRAW" | "LOSS";
  playerScore: number;
  opponentScore: number;
  rewardSp: number;
  createdAt: string;
  completedAt?: string;
  questions?: RenderedQuestion[];
  /** WAITING until the opponent has played the same questions; absent on old duels. */
  reviewState?: "READY" | "WAITING";
  review?: QuestionReview[];
}

export interface DuelLobby {
  active: DuelRecord[];
  localDate: string;
  energyLeft: number;
  energyMax: number;
  opponents: OpponentProfile[];
  incoming: DuelRecord[];
  history: DuelRecord[];
  rules: string[];
}

export interface StarCrewView {
  crewCode: string;
  formattedCode: string;
  name: string;
  weeklyTotalSp: number;
  members: Array<{
    studentId: string;
    maskedName: string;
    grade: number;
    buddyColor: string;
    weeklySp: number;
    isLeader: boolean;
  }>;
}

export interface ChallengeMeta {
  code: string;
  category: "OPEN" | "SEASONAL";
  title: string;
  description: string;
  metricLabel: string;
  icon: string;
  active: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  studentId: string;
  maskedName: string;
  grade: number;
  schoolCode: string;
  classCode: string;
  buddyColor: string;
  score: number;
  isCurrent: boolean;
}

export interface LeaderboardBoard {
  challenge: ChallengeMeta;
  scope: "CLASS" | "SCHOOL" | "NATIONAL";
  grade: number;
  viewMode: "TOP50" | "NEARBY";
  totalPilots: number;
  currentRank: number;
  refreshedAt: string;
  nextRefreshSec: number;
  entries: LeaderboardEntry[];
  hallOfFame: Array<{
    season: string;
    challenge: string;
    winnerName: string;
    grade: number;
    score: number;
  }>;
}

export type NotificationItem = components["schemas"]["NotificationItem"];

export interface BonusGiftStatus {
  localDate: string;
  claimed: boolean;
  rewardAc: number;
}

export interface CreatorSubmission {
  id: string;
  authorMask: string;
  grade: number;
  title: string;
  summary: string;
  status: string;
  submittedAt: string;
}

export interface EventsHub {
  sundayMeteorOpen: boolean;
  sundayWindowNotice: string;
  creatorQuarter: string;
  creatorTheme: string;
  creatorEntries: CreatorSubmission[];
}

// Phase 4 DTOs
export interface MiniGameZone {
  gameId: string;
  zone: "MEMORY" | "FLEXIBILITY" | "SPEED" | "PROBLEM_SOLVING" | "ADVENTURE";
  title: string;
  description: string;
  icon: string;
  accentColor: string;
  entryCostAc: number;
  unlockedToday: boolean;
  bestScore: number;
  legacyBestScore?: number;
}

export interface BrainGalaxyActiveSession {
  sessionId: string;
  gameId: string;
  sessionDate: string;
  seed: number;
  startedAt: string;
  lastSeenAt: string;
  windowEndAt: string;
}

export interface BrainGalaxyHub {
  localDate: string;
  isOpen: boolean;
  windowNotice: string;
  accountType: "SCHOOL" | "INDIVIDUAL";
  windowStart?: string;
  windowEnd?: string;
  /** Only while closed, and only when the schedule leaves opening hours. */
  nextOpenAt?: string;
  /** Local date of `nextOpenAt` in the student's timezone. */
  nextOpenDate?: string;
  idleTimeoutSec: number;
  dailyCapSec: number;
  usedSec: number;
  remainingSec: number;
  isLockedByTimer: boolean;
  activeSession?: BrainGalaxyActiveSession;
  zones: MiniGameZone[];
}

export interface BrainGalaxyHeartbeat {
  usedSec: number;
  remainingSec: number;
  isLockedByTimer: boolean;
  sessionId?: string;
  sessionDate?: string;
  sessionClosed?: boolean;
  closeReason?: string;
  currentLocalDate?: string;
  currentIsOpen: boolean;
  currentUsedSec: number;
  currentRemainingSec: number;
  currentLockedByTimer: boolean;
}

export interface BrainGalaxyEnterResponse {
  zone: MiniGameZone;
  heartbeat: BrainGalaxyHeartbeat;
  sessionId: string;
  sessionDate: string;
  seed: number;
  idleTimeoutSec: number;
  windowEndAt: string;
}

export interface BrainGalaxyGameMove {
  kind: string;
  board?: number;
  firstId?: string;
  secondId?: string;
  round?: number;
  accept?: boolean;
  side?: string;
  level?: number;
  weights?: number[];
  tileIndices?: number[];
}

export interface BrainGalaxyScoreResponse {
  gameId: string;
  score: number;
  bestScore: number;
  isNewRecord: boolean;
  remainingSec: number;
  alreadyFinalized?: boolean;
}

export interface StudentRosterItem {
  studentId: string;
  username: string;
  tempPassword: string;
  displayName: string;
  maskedName: string;
  grade: number;
  alumni: boolean;
  starPoints: number;
  masteryPct: number;
  accountProvisioned?: boolean;
}

export interface AdminSchoolMember {
  userId: string;
  email: string;
  displayName: string;
  role: "SCHOOL_ADMIN" | "TEACHER";
  createdAt: string;
}

export interface AdminSchoolSummary {
  id: string;
  name: string;
  countryCode: string;
  timezone: string;
  rolloverMonth: number;
  rolloverDay: number;
  licenseSeats: number;
  classroomCount: number;
  studentCount: number;
  staffCount: number;
  staff: AdminSchoolMember[];
  createdAt: string;
}

export interface CreateAdminSchoolPayload {
  name: string;
  countryCode?: string;
  timezone?: string;
  rolloverMonth?: number;
  rolloverDay?: number;
  licenseSeats?: number;
}

export interface AddAdminSchoolMemberPayload {
  email: string;
  displayName?: string;
  role: "SCHOOL_ADMIN" | "TEACHER";
}

export interface AdminSchoolMemberResult {
  schoolId: string;
  userId: string;
  email: string;
  displayName: string;
  role: "SCHOOL_ADMIN" | "TEACHER";
  createdNew: boolean;
  tempPassword?: string;
  createdAt: string;
}

export interface StudentCredentialResult {
  studentId: string;
  username: string;
  tempPassword: string;
  displayName: string;
  maskedName: string;
  grade: number;
  alumni: boolean;
  accountProvisioned: boolean;
  credentialVersion: number;
  credentialRotatedAt: string;
}

export interface Classroom {
  id: string;
  schoolId: string;
  schoolName: string;
  name: string;
  grade: number;
  teacherId: string;
  academicYear: number;
  rolloverMonth: number;
  rolloverDay: number;
  timezone: string;
  currentCalendarAcademicYear: number;
  nextRolloverDate: string;
  rolloverEligible: boolean;
  students: StudentRosterItem[];
}

export interface CSVImportReport {
  classId: string;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  createdPilots: StudentRosterItem[];
  issues: Array<{ row: number; reason: string }>;
}

export interface TopicHeatmapCell {
  skillCode: string;
  skillName: string;
  avgMasteryPct: number;
  weakCount: number;
  strongCount: number;
  attemptedCount: number;
  studentCount: number;
}

export interface BulkAssignmentRecord {
  id: string;
  classId: string;
  title: string;
  skillCodes: string[];
  questionCount: number;
  dueDate: string;
  assignedCount: number;
  completedCount: number;
  createdAt: string;
}

export interface ValidationCheckDTO {
  code: string;
  severity: "ERROR" | "WARNING";
  passed: boolean;
  message: string;
}

export interface ValidationReportDTO {
  scopeDisclaimer: string;
  structuralValid: boolean;
  contentHash: string;
  checks: ValidationCheckDTO[];
  errorCount: number;
  warningCount: number;
  evaluatedAt: string;
}

export interface EditorialReviewChecklistDTO {
  mathCorrectnessVerified: boolean;
  bilingualAccuracyVerified: boolean;
  gradeAppropriatenessVerified: boolean;
  solutionPedagogyVerified: boolean;
}

export interface EditorialReviewDTO {
  decision: "PENDING" | "APPROVED" | "CHANGES_REQUESTED";
  checklist: EditorialReviewChecklistDTO;
  submittedBy?: string;
  submittedAt?: string;
  submittedContentHash?: string;
  reviewerId?: string;
  reviewerRole?: string;
  reviewedAt?: string;
  reviewedContentHash?: string;
  notes?: string;
  selfApproved?: boolean;
  selfApprovalReason?: string;
  invalidatedByEdit?: boolean;
}

export interface EditorialReviewInputDTO {
  expectedContentHash: string;
  decision: "APPROVED" | "CHANGES_REQUESTED";
  checklist: EditorialReviewChecklistDTO;
  notes?: string;
  selfApprovalReason?: string;
}

export interface CMSQuestion {
  id?: string;
  code: string;
  grade: number;
  skillCode: string;
  difficulty: number;
  status?: "DRAFT" | "REVIEW" | "PUBLISHED";
  stemEn: string;
  stemId: string;
  hintEn: string;
  hintId: string;
  correctAnswer: string;
  solutionStepEn: string;
  solutionStepId: string;
  authorId?: string;
  authorRole?: string;
  contentHash?: string;
  review?: EditorialReviewDTO;
  validation?: ValidationReportDTO;
  publishedBy?: string;
  publishedAt?: string;
  updatedAt?: string;
}

export type QuestionReportMode = "DAILY_ORBIT" | "GALAXY_TRAINING" | "SPACE_ACADEMY" | "ASTRO_QUIZ";
export type QuestionReportReason = "WRONG_ANSWER" | "UNCLEAR" | "PICTURE" | "SOUND";

export interface QuestionReportInput {
  locale: "en" | "id";
  mode: QuestionReportMode;
  templateCode: string;
  /** Decimal string: some seeds exceed Number.MAX_SAFE_INTEGER. */
  seed: string;
  reason?: QuestionReportReason;
  message?: string;
}

/** The generated question a learner reported; set only on tickets sent from the question player. */
export interface FeedbackQuestionRef {
  templateCode: string;
  seed: string;
  mode: QuestionReportMode;
  reason?: QuestionReportReason;
}

export interface FeedbackTicket {
  id: string;
  questionCode: string;
  locale: string;
  message: string;
  status: "OPEN" | "IN_REVIEW" | "RESOLVED";
  category?: HelpTicketCategory;
  priority?: HelpTicketPriority;
  assigneeId?: string;
  resolutionNote?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt?: string;
  question?: FeedbackQuestionRef;
}

export interface HelpFeedbackReceipt {
  id: string;
  status: "OPEN" | "IN_REVIEW" | "RESOLVED";
}

export type HelpTicketStatus = "OPEN" | "IN_REVIEW" | "RESOLVED";
export type HelpTicketCategory =
  | "GENERAL"
  | "QUESTION"
  | "VIDEO_AUDIO"
  | "PRINTING"
  | "ACCOUNT_SETTINGS"
  | "OTHER";
export type HelpTicketPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type HelpTicketVisibility = "PUBLIC_REPLY" | "INTERNAL_NOTE";

export interface HelpTicketMessageDTO {
  id: string;
  visibility: HelpTicketVisibility;
  authorId?: string;
  authorRole?: string;
  body: string;
  createdAt: string;
}

export interface HelpTicketSummaryDTO {
  id: string;
  status: HelpTicketStatus;
  category: HelpTicketCategory;
  locale: string;
  priority?: HelpTicketPriority;
  message: string;
  reportReason?: string;
  createdAt: string;
  updatedAt: string;
  replyCount: number;
}

export interface HelpTicketDetailDTO extends HelpTicketSummaryDTO {
  messages: HelpTicketMessageDTO[];
}

export interface SupportTicketDTO extends FeedbackTicket {
  messages: HelpTicketMessageDTO[];
}

export interface HelpTicketReplyInput {
  message: string;
  reopen?: boolean;
}

export interface SupportTicketMessageInput {
  visibility: HelpTicketVisibility;
  body: string;
}

export interface SupportTicketFilters {
  status?: string;
  category?: string;
  locale?: string;
  priority?: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  details?: Record<string, unknown>;
  recordedAt: string;
}

export interface AdminCmsOverviewDTO {
  questions: CMSQuestion[];
  templates: Array<{ code: string; grade: number; skillCode: string }>;
  feedback: FeedbackTicket[];
  auditLogs: AuditLogEntry[];
}

export interface TTSStatusDTO {
  status: string;
  providerConfigured: boolean;
  cdnUploadConfigured: boolean;
  audioAvailable: boolean;
  durableStorage: boolean;
  cacheScope: string;
  fallbackMode: string;
  notice: string;
}

export interface TTSMetricsDTO {
  totalRequests: number;
  cacheHits: number;
  hitRatePct: number;
  cachedObjects: number;
  maxCachedObjects?: number;
  cacheScope?: string;
  durableStorage?: boolean;
  status?: string;
  providerConfigured?: boolean;
  cdnUploadConfigured?: boolean;
  audioAvailable?: boolean;
  fallbackMode?: string;
  notice?: string;
}

export interface TTSSynthesizeResult {
  hash: string;
  locale: string;
  voiceId: string;
  verbalized: string;
  audioUrl: string;
  audioAvailable?: boolean;
  status?: string;
  providerConfigured?: boolean;
  cdnUploadConfigured?: boolean;
  storageScope?: string;
  fallbackReason?: string;
  cacheHit: boolean;
  cacheControl: string;
  fallbackMode: string;
}

// Phase 5 DTOs
export interface PlanTier {
  code: "FREE_EXPLORER" | "GALAXY_PREMIUM_MONTHLY" | "GALAXY_PREMIUM_ANNUAL" | "SCHOOL_B2B";
  name: string;
  tagline: string;
  priceIdr: number;
  priceUsd: number;
  billingCycle: string;
  paymentMethods: string[];
  features: string[];
  recommended: boolean;
}

export interface InvoiceReceipt {
  id: string;
  planCode: string;
  provider: string;
  paymentMethod: string;
  currency: string;
  amount: string;
  status: string;
  issuedAt: string;
}

export interface SubscriptionView {
  accountId: string;
  billingEnabled: boolean;
  planCode: string;
  planName: string;
  status: string;
  autoRenew: boolean;
  cancelAtPeriodEnd?: boolean;
  currentPeriodEnd: string;
  graceUntil?: string;
  entitlements: {
    billingEnabled: boolean;
    planCode: string;
    allFeaturesUnlocked: boolean;
    fullStories: boolean;
    fullHotsAndQuiz: boolean;
    brainGalaxyHours: string;
  };
  invoices: InvoiceReceipt[];
}

export interface CheckoutSession {
  checkoutId: string;
  provider: string;
  paymentMethod: string;
  currency: string;
  amountMinor?: number;
  amountDisplay: string;
  sandboxUrl: string;
  status: string;
  expiresAt?: string;
}

// Privacy DTOs are maintained manually while privacy endpoints stay disabled
// (503-only) in OpenAPI; sync them from generated schema types once the
// endpoints are enabled after privacy/legal review.
export interface RetentionRule {
  store: string;
  action: string;
  retentionDays: number;
  basis: string;
}

export interface StoreProof {
  store: string;
  action: string;
  deletedCount: number;
  anonymizedCount: number;
  invalidatedCount: number;
  remainingPiiCount: number;
  verified: boolean;
}

export interface PrivacyJob {
  id: string;
  jobType: "EXPORT" | "ERASURE";
  accountIdHash: string;
  requestedByRole: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
  retentionPolicy: Record<string, RetentionRule>;
  storeProofs: StoreProof[];
  summary: Record<string, unknown>;
  errorMessage?: string;
  requestedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface PrivacyExportBundle {
  jobId?: string;
  accountId: string;
  exportedAt: string;
  planCode: string;
  invoiceCount: number;
  piiStatus: string;
  account?: Record<string, unknown>;
  children?: Array<Record<string, unknown>>;
  learningRecords?: Record<string, unknown>;
  stateStores?: Record<string, unknown>;
  economy?: Record<string, unknown>;
  billing?: Record<string, unknown>;
  auditLogs?: Array<Record<string, unknown>>;
  helpdesk?: Record<string, unknown>;
  retentionPolicy?: Record<string, RetentionRule>;
  storeCounts?: Record<string, number>;
}

export interface ErasureReceipt {
  jobId?: string;
  accountId: string;
  status?: string;
  purged: boolean;
  purgedAt: string;
  retainedPii: number;
  storeProofs?: StoreProof[];
  retentionPolicy?: Record<string, RetentionRule>;
  summary?: Record<string, unknown>;
}

export class ApiError extends Error {
  status: number;
  detail?: string;
  code?: string;
  readonly sessionExpired: boolean;

  constructor(
    status: number,
    message: string,
    detail?: string,
    sessionExpired = false,
    code?: string
  ) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.code = code;
    this.sessionExpired = sessionExpired;
  }
}

export interface ApiClientOptions {
  /** Captures an opaque session epoch before a request/refresh starts so stale callbacks after logout or account switch are ignored. */
  captureSessionToken?: () => number;
  /** Returns false while logout is in flight so no refresh request starts during logout. */
  canRefresh?: () => boolean;
  /** Called when an automatic /api/v1/auth/refresh succeeds so the app can sync its auth state. */
  onSessionRefreshed?: (user: Principal, capturedToken?: number) => void;
  /** Called when a protected request gets 401 and refresh also fails with 401/403 (or retry still returns 401). */
  onSessionExpired?: (capturedToken?: number) => void;
}

const AUTH_NO_REFRESH_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/refresh",
  "/api/v1/auth/logout",
  "/api/v1/auth/me",
  "/api/v1/auth/reauthenticate",
]);

type RefreshOutcome =
  | { ok: true; user: Principal }
  | { ok: false; error: unknown; unauthenticated: boolean };

/** A lost connection can leave a request open for minutes. The server accepts the same refresh
 * token again for one minute, so give up early enough to try again. */
const REFRESH_TIMEOUT_MS = 15_000;
/** A tab the device has put to sleep may hold the lock. The server copes with two renewals. */
const REFRESH_LOCK_WAIT_MS = 5_000;

/**
 * Lets the tabs of one site renew the session one after another. `waited` tells the task that
 * another tab may just have renewed it. Browsers without Web Locks run the task at once.
 */
async function withRefreshLock<T>(name: string, task: (waited: boolean) => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return task(false);
  let started: Promise<T> | undefined;
  const start = (waited: boolean) => (started ??= task(waited));
  try {
    await locks.request(name, { ifAvailable: true }, (lock) => (lock ? start(false) : undefined));
    if (!started) {
      await locks.request(name, { signal: AbortSignal.timeout(REFRESH_LOCK_WAIT_MS) }, () => start(true));
    }
  } catch {
    // Waited too long, or the browser refuses locks here. A failure of the task itself is
    // reported by the promise below.
  }
  return start(true);
}

export function createApiClient(baseUrl: string, options?: ApiClientOptions) {
  const cleanBase = baseUrl.replace(/\/$/, "");
  let refreshInFlight: Promise<RefreshOutcome> | null = null;
  let refreshAbortController: AbortController | null = null;

  function abortInFlightRefresh() {
    if (refreshAbortController) {
      refreshAbortController.abort();
      refreshAbortController = null;
    }
    refreshInFlight = null;
  }

  async function parseApiError(res: Response, sessionExpired = false): Promise<ApiError> {
    let detail: string | undefined;
    let code: string | undefined;
    try {
      const body = (await res.json()) as { detail?: string; title?: string; code?: string };
      detail = body.detail ?? body.title;
      code = body.code;
    } catch {
      // ignore non-json errors
    }
    return new ApiError(res.status, detail ?? `HTTP ${res.status}`, detail, sessionExpired, code);
  }

  function performRefresh(expectedToken?: number): Promise<RefreshOutcome> {
    if (options?.canRefresh && !options.canRefresh()) {
      return Promise.resolve({
        ok: false,
        error: new ApiError(401, "unauthenticated"),
        unauthenticated: false,
      });
    }
    if (refreshInFlight) {
      return refreshInFlight;
    }
    const token = expectedToken ?? options?.captureSessionToken?.();
    const controller = new AbortController();
    refreshAbortController = controller;
    refreshInFlight = withRefreshLock(`planetlogi-refresh:${cleanBase}`, async (waited): Promise<RefreshOutcome> => {
      // Another tab may have renewed the shared cookies. Then this one is still signed in.
      const signedInUser = async () => {
        const res = await fetch(`${cleanBase}/api/v1/auth/me`, {
          credentials: "include",
          signal: controller.signal,
        });
        if (res.ok) return ((await res.json()) as { user: Principal }).user;
        // Always read the reply. The browser keeps the request open until then.
        const error = await parseApiError(res);
        if (res.status === 401 || res.status === 403) return null;
        throw error;
      };
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REFRESH_TIMEOUT_MS);
      try {
        let user = waited ? await signedInUser() : null;
        if (!user) {
          const res = await fetch(`${cleanBase}/api/v1/auth/refresh`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
          });
          if (res.ok) {
            user = ((await res.json()) as { user: Principal }).user;
          } else {
            const isUnauth = res.status === 401 || res.status === 403;
            const error = await parseApiError(res, isUnauth);
            if (isUnauth && !controller.signal.aborted) user = await signedInUser();
            if (!user && !controller.signal.aborted) {
              return { ok: false, error, unauthenticated: isUnauth };
            }
          }
        }
        if (!user || controller.signal.aborted) {
          return {
            ok: false,
            // A 401 would read as signed out, and a slow connection is not that.
            error: timedOut
              ? new DOMException("refresh timed out", "AbortError")
              : new ApiError(401, "refresh aborted"),
            unauthenticated: false,
          };
        }
        options?.onSessionRefreshed?.(user, token);
        return { ok: true, user };
      } catch (err) {
        return { ok: false, error: err, unauthenticated: false };
      } finally {
        clearTimeout(timeout);
        if (refreshAbortController === controller) {
          refreshAbortController = null;
          refreshInFlight = null;
        }
      }
    });
    return refreshInFlight;
  }

  async function fetchWithAuth(path: string, init?: RequestInit, allowRefresh = true): Promise<Response> {
    const reqToken = options?.captureSessionToken?.();
    const res = await fetch(`${cleanBase}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const pathname = path.split("?")[0] ?? path;
      const sessionChanged =
        reqToken !== undefined &&
        options?.captureSessionToken !== undefined &&
        options.captureSessionToken() !== reqToken;
      const skipRefresh =
        AUTH_NO_REFRESH_PATHS.has(pathname) || pathname.startsWith("/api/v1/billing/webhooks/");
      if (res.status === 401 && !skipRefresh && !sessionChanged) {
        if (allowRefresh) {
          if (options?.canRefresh && !options.canRefresh()) {
            throw await parseApiError(res, false);
          }
          const outcome = await performRefresh(reqToken);
          if (outcome.ok) {
            const changedDuringRefresh =
              reqToken !== undefined &&
              options?.captureSessionToken !== undefined &&
              options.captureSessionToken() !== reqToken;
            if (!changedDuringRefresh) {
              return fetchWithAuth(path, init, false);
            }
            throw await parseApiError(res, false);
          } else if (outcome.unauthenticated) {
            options?.onSessionExpired?.(reqToken);
            throw await parseApiError(res, true);
          } else {
            // Transient refresh failure (503 / network / abort): propagate the refresh failure
            // instead of reporting the original 401, and never flag confirmed session expiry.
            throw outcome.error;
          }
        } else {
          // Retry after a successful refresh still returned 401: treat session as expired.
          options?.onSessionExpired?.(reqToken);
          throw await parseApiError(res, true);
        }
      }
      throw await parseApiError(res, false);
    }
    return res;
  }

  async function request<T>(path: string, init?: RequestInit, allowRefresh = true): Promise<T> {
    const res = await fetchWithAuth(
      path,
      {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(init?.headers ?? {}),
        },
      },
      allowRefresh
    );
    if (res.status === 204 || res.status === 205) {
      return undefined as T;
    }
    return (await res.json()) as T;
  }

  async function downloadCsv(path: string, fallbackFilename: string): Promise<CsvDownloadResult> {
    const initialSessionToken = options?.captureSessionToken?.();
    const sessionChanged = () =>
      options?.captureSessionToken !== undefined &&
      options.captureSessionToken() !== initialSessionToken;
    const res = await fetchWithAuth(path, {
      method: "GET",
      headers: { Accept: "text/csv, application/json" },
    });
    if (sessionChanged()) {
      throw new ApiError(401, "Session changed during download");
    }
    const contentType =
      (res.headers.get("Content-Type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (contentType !== "text/csv") {
      throw new ApiError(
        res.ok ? 502 : res.status,
        `unexpected response content type: ${contentType || "unknown"}`
      );
    }
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const match = disposition.match(/filename="?([^";]+)"?/i);
    const rawName = match?.[1]?.trim() ?? "";
    const safeName =
      rawName &&
      !rawName.includes("..") &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.csv$/.test(rawName)
        ? rawName
        : fallbackFilename;
    const blob = await res.blob();
    if (sessionChanged()) {
      throw new ApiError(401, "Session changed during download");
    }
    return { blob, filename: safeName };
  }

  return {
    // Auth
    login(identifier: string, password: string) {
      abortInFlightRefresh();
      return request<{ user: Principal }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      });
    },
    registerParent(payload: RegisterParentPayload) {
      abortInFlightRefresh();
      return request<{ user: Principal; child?: Principal; sessionIssued?: boolean }>(
        "/api/v1/auth/register",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
    },
    acceptPrivacyNotice(payload: { parentId: string; privacyNoticeVersion: string; locale: "en" | "id" }) {
      return request<{ ok: boolean }>("/api/v1/auth/privacy-consent", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    requestPasswordReset(email: string) {
      return request<{ sent: boolean; devCode?: string }>("/api/v1/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
    },
    confirmPasswordReset(payload: { email: string; code: string; newPassword: string }) {
      return request<{ ok: boolean }>("/api/v1/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    me() {
      return request<{ user: Principal }>("/api/v1/auth/me", { method: "GET" });
    },
    async refresh(expectedToken?: number) {
      const outcome = await performRefresh(expectedToken);
      if (!outcome.ok) {
        throw outcome.error;
      }
      return { user: outcome.user };
    },
    logout() {
      abortInFlightRefresh();
      return request<{ ok: boolean }>("/api/v1/auth/logout", { method: "POST" });
    },
    lockParentSession() {
      return request<{ locked: boolean }>("/api/v1/auth/lock", { method: "POST" });
    },
    async reauthenticateParent(password: string) {
      const reqToken = options?.captureSessionToken?.();
      const submit = () =>
        request<{ verified: boolean; reauthExpiresAt: string }>(
          "/api/v1/auth/reauthenticate",
          {
            method: "POST",
            body: JSON.stringify({ password }),
          },
          false
        );
      try {
        return await submit();
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 401 || !/^unauthenticated$/i.test(err.message.trim())) {
          throw err;
        }
        const changedBeforeRefresh =
          reqToken !== undefined &&
          options?.captureSessionToken !== undefined &&
          options.captureSessionToken() !== reqToken;
        if (changedBeforeRefresh) {
          throw err;
        }
        if (options?.canRefresh && !options.canRefresh()) {
          throw err;
        }
        const outcome = await performRefresh(reqToken);
        if (outcome.ok) {
          const changedDuringRefresh =
            reqToken !== undefined &&
            options?.captureSessionToken !== undefined &&
            options.captureSessionToken() !== reqToken;
          if (changedDuringRefresh) {
            throw err;
          }
          return await submit();
        }
        if (outcome.unauthenticated) {
          options?.onSessionExpired?.(reqToken);
          throw new ApiError(401, err.message, err.detail, true, err.code);
        }
        throw outcome.error;
      }
    },
    async getLiveFeed() {
      const res = await request<{ items?: LiveFeedItem[] | null }>("/api/v1/auth/live-feed", {
        method: "GET",
      });
      return { items: res.items ?? [] };
    },
    requestParentOtp() {
      return request<{ sent: boolean; devCode?: string }>("/api/v1/auth/otp/request", {
        method: "POST",
      });
    },
    verifyParentOtp(code: string) {
      return request<{ verified: boolean }>("/api/v1/auth/otp/verify", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
    },

    // Daily Orbit
    getDailyOrbitPlacement(locale: string, grade = 1) {
      return request<{ questions: RenderedQuestion[] }>(
        `/api/v1/daily-orbit/placement?locale=${locale}&grade=${grade}`
      );
    },
    submitDailyOrbitPlacement(answers: DailyOrbitPlacementAnswer[], locale: string, grade = 1) {
      return request<DailyOrbitPlacementResult>(
        `/api/v1/daily-orbit/placement?locale=${locale}&grade=${grade}`,
        { method: "POST", body: JSON.stringify({ answers }) }
      );
    },
    getDailyOrbitToday(locale: string, grade = 1) {
      return request<DailyOrbitSession>(`/api/v1/daily-orbit/today?locale=${locale}&grade=${grade}`);
    },
    submitDailyOrbit(
      slotIndex: number,
      answers: Record<string, string>,
      locale: string,
      grade = 1,
      questionMeta?: { templateCode?: string; seed?: number }
    ) {
      return request<{ slot: DailyOrbitSlot; session: DailyOrbitSession }>(
        `/api/v1/daily-orbit/submit?locale=${locale}&grade=${grade}`,
        {
          method: "POST",
          body: JSON.stringify({
            slotIndex,
            answers,
            templateCode: questionMeta?.templateCode,
            seed: questionMeta?.seed,
          }),
        }
      );
    },
    skipDailyOrbit(slotIndex: number, locale: string, grade = 1) {
      return request<{ slot: DailyOrbitSlot; session: DailyOrbitSession }>(
        `/api/v1/daily-orbit/skip?locale=${locale}&grade=${grade}`,
        { method: "POST", body: JSON.stringify({ slotIndex }) }
      );
    },
    changeDailyOrbitQuestion(slotIndex: number, mode: "easier" | "harder" | "topic", previewToken: string, locale: string, grade = 1) {
      return request<{ slot: DailyOrbitSlot; session: DailyOrbitSession }>(
        `/api/v1/daily-orbit/change-question?locale=${locale}&grade=${grade}`,
        { method: "POST", body: JSON.stringify({ slotIndex, mode, previewToken }) }
      );
    },
    setDailyOrbitTier(tier: DailyOrbitTier, locale: string, grade = 1) {
      return request<DailyOrbitSession>(
        `/api/v1/daily-orbit/tier?locale=${locale}&grade=${grade}`,
        { method: "PATCH", body: JSON.stringify({ tier }) }
      );
    },
    setDailyOrbitCurricula(curricula: string[], locale: string, grade = 1) {
      return request<DailyOrbitSession>(
        `/api/v1/daily-orbit/curricula?locale=${locale}&grade=${grade}`,
        { method: "PATCH", body: JSON.stringify({ curricula }) }
      );
    },

    // Streak
    getStreakStatus() {
      return request<StreakStatus>("/api/v1/streak/status");
    },
    getStreakCalendar(month?: string) {
      const q = month ? `?month=${encodeURIComponent(month)}` : "";
      return request<{ days: StreakCalendarDay[] }>(`/api/v1/streak/calendar${q}`);
    },
    setStreakReminder(enabled: boolean, timeLocal?: string) {
      return request<StreakStatus>("/api/v1/streak/reminder", {
        method: "POST",
        body: JSON.stringify({ enabled, timeLocal }),
      });
    },

    // Galaxy Training
    getCurricula(locale: string) {
      return request<{ curricula: CurriculumSummary[] }>(`/api/v1/training/curricula?locale=${locale}`);
    },
    getSkills(
      curriculum: string,
      grade: number,
      locale: string,
      studentId?: string,
      difficulty?: DifficultyFilter
    ) {
      const child = studentId ? `&studentId=${encodeURIComponent(studentId)}` : "";
      const diff =
        difficulty && difficulty !== "all"
          ? `&difficulty=${encodeURIComponent(difficulty)}`
          : "";
      return request<{ skills: SkillView[] }>(
        `/api/v1/training/skills?curriculum=${encodeURIComponent(curriculum)}&grade=${grade}&locale=${locale}${child}${diff}`
      );
    },
    getHotsWheel(ageBand: string, locale: string, difficulty?: DifficultyFilter) {
      const diff =
        difficulty && difficulty !== "all"
          ? `&difficulty=${encodeURIComponent(difficulty)}`
          : "";
      return request<{ quadrants: HOTSQuadrant[] }>(
        `/api/v1/training/hots?ageBand=${encodeURIComponent(ageBand)}&locale=${locale}${diff}`
      );
    },
    startPracticeSession(
      skillCode: string,
      locale: string,
      difficulty?: DifficultyFilter,
      curriculum?: string,
      resumeEligible?: boolean,
      heuristicCode?: string
    ) {
      const body: { skillCode: string; difficulty?: string; curriculum?: string; heuristicCode?: string; resumeEligible?: boolean } = {
        skillCode,
        heuristicCode,
        resumeEligible,
      };
      if (difficulty && difficulty !== "all") {
        body.difficulty = difficulty;
      }
      const selectedCurriculum = curriculum?.trim();
      if (selectedCurriculum) {
        body.curriculum = selectedCurriculum;
      }
      return request<PracticeSession>(`/api/v1/training/sessions?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    getActivePracticeSession(locale: string) {
      return request<PracticeSession>(`/api/v1/training/sessions/active?locale=${encodeURIComponent(locale)}`);
    },
    submitPracticeAnswer(
      sessionId: string,
      questionIndex: number,
      answers: Record<string, string>,
      locale: string
    ) {
      return request<{
        result: GradeResult;
        session: PracticeSessionProgress;
        /** The question was answered before; `result` belongs to `submittedAnswer`, the first answer. */
        alreadyAnswered?: boolean;
        submittedAnswer?: Record<string, string>;
      }>(
        `/api/v1/training/sessions/submit?locale=${locale}`,
        { method: "POST", body: JSON.stringify({ sessionId, questionIndex, answers }) }
      );
    },
    bookmarkPracticeQuestion(sessionId: string, questionIndex: number, bookmarked: boolean) {
      return request<BookmarkResponse>("/api/v1/training/sessions/bookmark", {
        method: "POST",
        body: JSON.stringify({ sessionId, questionIndex, bookmarked }),
      });
    },
    getPracticeReview(sessionId: string, locale: string) {
      return request<PracticeReviewView>(
        `/api/v1/training/sessions/${encodeURIComponent(sessionId)}/review?locale=${locale}`
      );
    },
    startSpeedDrill(params: {
      grade: number;
      durationSec: 120 | 300;
      curriculum?: string;
      difficulty?: DifficultyFilter;
      skillCode?: string;
      locale: string;
    }) {
      return request<SpeedDrillView>(`/api/v1/training/speed-drills?locale=${params.locale}`, {
        method: "POST",
        body: JSON.stringify({
          grade: params.grade,
          durationSec: params.durationSec,
          curriculum: params.curriculum,
          difficulty: params.difficulty,
          skillCode: params.skillCode,
        }),
      });
    },
    getSpeedDrill(drillId: string, locale: string) {
      return request<SpeedDrillView>(
        `/api/v1/training/speed-drills/${encodeURIComponent(drillId)}?locale=${locale}`
      );
    },
    /** The drill that can still be continued; 404 when there is none. */
    getActiveSpeedDrill(locale: string) {
      return request<SpeedDrillView>(`/api/v1/training/speed-drills/active?locale=${locale}`);
    },
    pauseSpeedDrill(drillId: string, locale: string) {
      return request<SpeedDrillView>(
        `/api/v1/training/speed-drills/${encodeURIComponent(drillId)}/pause?locale=${locale}`,
        { method: "POST" }
      );
    },
    resumeSpeedDrill(drillId: string, locale: string) {
      return request<SpeedDrillView>(
        `/api/v1/training/speed-drills/${encodeURIComponent(drillId)}/resume?locale=${locale}`,
        { method: "POST" }
      );
    },
    submitSpeedDrillAnswer(
      drillId: string,
      questionIndex: number,
      answers: Record<string, string>,
      locale: string
    ) {
      return request<SpeedDrillAnswerResponse>(
        `/api/v1/training/speed-drills/${encodeURIComponent(drillId)}/answer?locale=${locale}`,
        { method: "POST", body: JSON.stringify({ questionIndex, answers }) }
      );
    },
    bookmarkSpeedDrillQuestion(drillId: string, questionIndex: number, bookmarked: boolean) {
      return request<BookmarkResponse>(
        `/api/v1/training/speed-drills/${encodeURIComponent(drillId)}/bookmark`,
        { method: "POST", body: JSON.stringify({ questionIndex, bookmarked }) }
      );
    },
    finishSpeedDrill(drillId: string, locale: string) {
      return request<SpeedDrillView>(
        `/api/v1/training/speed-drills/${encodeURIComponent(drillId)}/finish?locale=${locale}`,
        { method: "POST" }
      );
    },
    getWeeklyGoal(studentId?: string) {
      const q = studentId ? `?studentId=${encodeURIComponent(studentId)}` : "";
      return request<WeeklyGoalView>(`/api/v1/training/weekly-goal${q}`);
    },
    getMistakes(locale: string, filters: {
      grade?: number; topic?: string; source?: Mistake["source"];
      status?: Mistake["status"]; page?: number; limit?: number; after?: string; afterTime?: string;
    } = {}) {
      const query = new URLSearchParams({ locale });
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(key, String(value));
      }
      return request<{ items: Mistake[]; total: number }>(`/api/v1/practice/mistakes?${query}`);
    },
    retryMistake(id: string, revision: number, answers: Record<string, string>, locale: string) {
      return request<MistakeRetry>(
        `/api/v1/practice/mistakes/${encodeURIComponent(id)}/retry?locale=${encodeURIComponent(locale)}`,
        { method: "POST", body: JSON.stringify({ revision, answers }) }
      );
    },
    getReviewQueue(locale: string) {
      return request<ReviewQueueView>(
        `/api/v1/training/review-queue?locale=${encodeURIComponent(locale)}`
      );
    },
    updateWeeklyGoal(params: {
      goalType: "QUESTIONS" | "ACTIVE_DAYS";
      targetValue: number;
      studentId?: string;
    }) {
      return request<WeeklyGoalView>("/api/v1/training/weekly-goal", {
        method: "PUT",
        body: JSON.stringify(params),
      });
    },

    // Reports
    getProficiencyReport(curriculum: string, grade: number, locale: string, childId?: string) {
      return request<ProficiencyReport>(
        `/api/v1/reports/proficiency?curriculum=${encodeURIComponent(curriculum)}&grade=${grade}&locale=${locale}${childId ? `&childId=${encodeURIComponent(childId)}` : ""}`
      );
    },
    getHighScoreReport(curriculum: string, grade: number, locale: string, childId?: string) {
      return request<HighScoreReport>(
        `/api/v1/reports/high-score?curriculum=${encodeURIComponent(curriculum)}&grade=${grade}&locale=${locale}${childId ? `&childId=${encodeURIComponent(childId)}` : ""}`
      );
    },
    getStudentReportCard(params: {
      curriculum?: string;
      grade?: number;
      locale?: string;
      childId?: string;
    }) {
      const sp = new URLSearchParams();
      sp.set("curriculum", params.curriculum || "ALL");
      sp.set("grade", String(params.grade ?? 0));
      sp.set("locale", params.locale === "id" ? "id" : "en");
      if (params.childId) sp.set("childId", params.childId);
      return request<StudentReportCard>(`/api/v1/reports/report-card?${sp.toString()}`);
    },
    getParentSkillInsights(params: {
      curriculum?: string;
      grade?: number;
      locale?: string;
      childId?: string;
    }) {
      const sp = new URLSearchParams();
      sp.set("curriculum", params.curriculum || "ALL");
      sp.set("grade", String(params.grade ?? 0));
      sp.set("locale", params.locale === "id" ? "id" : "en");
      if (params.childId) sp.set("childId", params.childId);
      return request<ParentSkillInsights>(`/api/v1/reports/parent-insights?${sp.toString()}`);
    },
    downloadStudentReportCsv(params: {
      curriculum?: string;
      grade?: number;
      locale?: string;
      childId?: string;
    }) {
      const sp = new URLSearchParams();
      const loc = params.locale === "id" ? "id" : "en";
      const g = params.grade ?? 0;
      sp.set("curriculum", params.curriculum || "ALL");
      sp.set("grade", String(g));
      sp.set("locale", loc);
      if (params.childId) sp.set("childId", params.childId);
      const gradeTok = g >= 1 && g <= 6 ? `g${g}` : "all";
      return downloadCsv(
        `/api/v1/reports/export/csv?${sp.toString()}`,
        `planetlogi-student-progress-${gradeTok}-${loc}.csv`
      );
    },
    getClassReportCard(classId: string, locale = "en") {
      const loc = locale === "id" ? "id" : "en";
      return request<ClassReportCard>(
        `/api/v1/reports/classes/${encodeURIComponent(classId)}/report-card?locale=${loc}`
      );
    },
    downloadClassReportCsv(classId: string, locale = "en", grade = 0) {
      const loc = locale === "id" ? "id" : "en";
      const gradeTok = grade >= 1 && grade <= 6 ? `g${grade}` : "all";
      return downloadCsv(
        `/api/v1/reports/classes/${encodeURIComponent(classId)}/export/csv?locale=${loc}`,
        `planetlogi-class-progress-${gradeTok}-${loc}.csv`
      );
    },

    // Space Academy
    getAcademyTopics(grade: number, locale: string, curriculum?: string) {
      const params = new URLSearchParams({
        grade: String(grade),
        locale,
      });
      const trimmed = curriculum?.trim();
      if (trimmed && trimmed !== "ALL") {
        params.set("curriculum", trimmed);
      }
      return request<AcademyTopicsResponse>(
        `/api/v1/academy/topics?${params.toString()}`
      );
    },
    getAcademyLesson(code: string, locale: string) {
      return request<AcademyLessonDetail>(
        `/api/v1/academy/lessons/${encodeURIComponent(code)}?locale=${locale}`
      );
    },
    saveAcademyDraft(
      lessonCode: string,
      questionIndex: number,
      answers: Record<string, string>,
      locale: string,
      setId?: string
    ) {
      const body: {
        lessonCode: string;
        questionIndex: number;
        answers: Record<string, string>;
        setId?: string;
      } = { lessonCode, questionIndex, answers };
      if (setId) body.setId = setId;
      return request<AcademyLessonDetail>(`/api/v1/academy/do-learn/save?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    checkAcademyAnswer(
      lessonCode: string,
      questionIndex: number,
      answers: Record<string, string>,
      locale: string,
      setId?: string
    ) {
      const body: {
        lessonCode: string;
        questionIndex: number;
        answers: Record<string, string>;
        setId?: string;
      } = { lessonCode, questionIndex, answers };
      if (setId) body.setId = setId;
      return request<{ result: GradeResult; lesson: AcademyLessonDetail }>(
        `/api/v1/academy/do-learn/check?locale=${locale}`,
        { method: "POST", body: JSON.stringify(body) }
      );
    },
    freshAcademySet(lessonCode: string, locale: string, setId?: string) {
      const body: { lessonCode: string; setId?: string } = { lessonCode };
      if (setId) body.setId = setId;
      return request<AcademyLessonDetail>(`/api/v1/academy/do-learn/fresh-set?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    revealAcademyHint(
      lessonCode: string,
      questionIndex: number,
      expectedStage: number,
      locale: string,
      setId?: string
    ) {
      const body: {
        lessonCode: string;
        questionIndex: number;
        expectedStage: number;
        setId?: string;
      } = { lessonCode, questionIndex, expectedStage };
      if (setId) body.setId = setId;
      return request<AcademyHintRevealResult>(
        `/api/v1/academy/do-learn/hint?locale=${locale}`,
        { method: "POST", body: JSON.stringify(body) }
      );
    },
    toggleAcademySelfCheck(lessonCode: string, itemKey: string, checked: boolean, locale: string) {
      return request<AcademyLessonDetail>(`/api/v1/academy/self-check?locale=${locale}`, {
        method: "PATCH",
        body: JSON.stringify({ lessonCode, itemKey, checked }),
      });
    },
    retryAcademyScroll(lessonCode: string, locale: string) {
      return request<AcademyLessonDetail>(`/api/v1/academy/scroll/retry?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ lessonCode }),
      });
    },

    // AstroQuiz
    getAstroQuizPapers(grade: number, category: string, locale: string) {
      return request<{ papers: AstroQuizPaperSummary[]; supplyPodClaimedThisWeek: boolean }>(
        `/api/v1/astro-quiz/papers?grade=${grade}&category=${encodeURIComponent(category)}&locale=${locale}`
      );
    },
    openAstroQuizPaper(code: string, locale: string) {
      return request<AstroQuizAttemptView>(
        `/api/v1/astro-quiz/papers/${encodeURIComponent(code)}?locale=${locale}`
      );
    },
    saveAstroQuizPaper(code: string, elapsedSec: number, drafts: Record<number, Record<string, string>>, locale: string) {
      return request<AstroQuizAttemptView>(
        `/api/v1/astro-quiz/papers/${encodeURIComponent(code)}/save?locale=${locale}`,
        // keepalive: a save in progress finishes even when the learner reloads or closes the tab.
        { method: "POST", body: JSON.stringify({ elapsedSec, drafts }), keepalive: true }
      );
    },
    submitAstroQuizPaper(code: string, elapsedSec: number, drafts: Record<number, Record<string, string>>, locale: string) {
      return request<AstroQuizAttemptView>(
        `/api/v1/astro-quiz/papers/${encodeURIComponent(code)}/submit?locale=${locale}`,
        { method: "POST", body: JSON.stringify({ elapsedSec, drafts }) }
      );
    },
    retakeAstroQuizPaper(code: string, locale: string) {
      return request<AstroQuizAttemptView>(
        `/api/v1/astro-quiz/papers/${encodeURIComponent(code)}/retake?locale=${locale}`,
        { method: "POST" }
      );
    },
    getPrintablePaper(code: string, locale: string, includeKey = false) {
      return request<PrintablePaper>(
        `/api/v1/astro-quiz/papers/${encodeURIComponent(code)}/print?locale=${locale}&includeKey=${includeKey}`
      );
    },

    // Assignments
    getAssignments(status = "ALL", assignedBy = "ALL", year = 0) {
      return request<{ assignments: AssignmentSummary[] }>(
        `/api/v1/assignments?status=${encodeURIComponent(status)}&assignedBy=${encodeURIComponent(assignedBy)}&year=${year}`
      );
    },
    createCustomAssignment(payload: {
      studentId?: string;
      title: string;
      dueDate?: string;
      templateCodes: string[];
      requestId?: string;
    }) {
      return request<AssignmentSummary>("/api/v1/assignments/custom", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    getAssignmentDetail(id: string, locale: string) {
      return request<AssignmentDetail>(
        `/api/v1/assignments/${encodeURIComponent(id)}?locale=${locale}`
      );
    },
    submitAssignmentQuestion(id: string, questionIndex: number, answers: Record<string, string>, locale: string) {
      return request<{ result: GradeResult; assignment: AssignmentDetail }>(
        `/api/v1/assignments/${encodeURIComponent(id)}/submit?locale=${locale}`,
        { method: "POST", body: JSON.stringify({ questionIndex, answers }) }
      );
    },

    // Profile & Parent Portal
    getProfileBundle(childId?: string) {
      return request<ProfileBundle>(
        `/api/v1/profile/bundle${childId ? `?childId=${encodeURIComponent(childId)}` : ""}`
      );
    },
    /** "Later" is stored with the account, so no device asks again for 14 days. */
    postponeProfileCheck() {
      return request<{ profileCheckLaterUntil: string }>("/api/v1/profile/check/later", {
        method: "POST",
      });
    },
    confirmProfileCheck(payload: ProfileCheckInput) {
      return request<ProfileCheckResponse>("/api/v1/profile/check", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    getProfileChildren() {
      return request<{ children: ProfileBundle["child"][] }>("/api/v1/profile/children");
    },
    createProfileChild(payload: CreateChildPayload) {
      return request<{ child: ProfileBundle["child"] }>("/api/v1/profile/children", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    resetChildPassword(childId: string, payload: ResetChildPasswordPayload) {
      return request<{ ok: boolean }>(
        `/api/v1/profile/children/${encodeURIComponent(childId)}/reset-password`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
    },
    requestParentOTP() {
      return request<{ sent: boolean; devCode?: string }>("/api/v1/auth/otp/request", {
        method: "POST",
      });
    },
    updateProfileSettings(payload: {
      childId?: string;
      otpEnabled?: boolean;
      otpCode?: string;
      language?: "en" | "id";
      dailyOrbitCurricula?: string[];
      starDuelCurricula?: string[];
      brainGalaxyDailyCapMin?: number;
      brainGalaxyWindowStart?: string;
      brainGalaxyWindowEnd?: string;
    }) {
      return request<ProfileBundle>("/api/v1/profile/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    },
    updatePreferredTheme(preferredTheme: ThemeId) {
      return request<{ preferredTheme: ThemeId }>("/api/v1/profile/theme", {
        method: "PATCH",
        body: JSON.stringify({ preferredTheme }),
      });
    },
    getParentOverview(locale: string, childId?: string) {
      return request<ParentChildOverview>(
        `/api/v1/parent/overview?locale=${locale}${childId ? `&childId=${encodeURIComponent(childId)}` : ""}`
      );
    },
    getDigestPreferences() {
      return request<WeeklyDigestPreferences>("/api/v1/profile/digest-preferences");
    },
    updateDigestPreferences(payload: UpdateWeeklyDigestPreferencesPayload) {
      return request<WeeklyDigestPreferences>("/api/v1/profile/digest-preferences", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    },
    unsubscribeWeeklyDigest(token: string) {
      return request<{ ok: boolean; alreadyUnsubscribed: boolean }>(
        "/api/v1/parent/digest/unsubscribe",
        {
          method: "POST",
          body: JSON.stringify({ token }),
        }
      );
    },
    updateChildSchoolGrade(childId: string, payload: UpdateChildSchoolGradePayload) {
      return request<{ child: ProfileBundle["child"] }>(
        `/api/v1/profile/children/${encodeURIComponent(childId)}/school-grade`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      );
    },

    // Phase 3: Super Nova
    getSuperNovaHub(locale: string, page = 1) {
      return request<SuperNovaHubSummary>(`/api/v1/super-nova/hub?locale=${locale}&page=${page}`);
    },
    startSuperSight(isPractice: boolean, locale: string) {
      return request<SuperSightSession>(`/api/v1/super-nova/super-sight/start?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ isPractice }),
      });
    },
    tapSuperSight(sessionId: string, x: number, y: number, locale: string) {
      return request<{ hit: boolean; session: SuperSightSession }>(
        `/api/v1/super-nova/super-sight/tap?locale=${locale}`,
        { method: "POST", body: JSON.stringify({ sessionId, x, y }) }
      );
    },
    /** Ends the round and records the score it has reached. Safe to repeat. */
    finishSuperSight(sessionId: string, locale: string) {
      return request<SuperSightSession>(`/api/v1/super-nova/super-sight/finish?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ sessionId }),
      });
    },
    startSuperWarp(isPractice: boolean, locale: string) {
      return request<SuperWarpStart>(`/api/v1/super-nova/super-warp/start?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ isPractice }),
      });
    },
    /** `pause` numbers the pauses of a sprint from 1. It can be repeated while that pause is on; out of order it is refused (409). */
    pauseSuperWarp(sessionId: string, pause: number, locale: string) {
      return request<SuperWarpClock>(`/api/v1/super-nova/super-warp/pause?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ sessionId, pause }),
      });
    },
    resumeSuperWarp(sessionId: string, pause: number, locale: string) {
      return request<SuperWarpClock>(`/api/v1/super-nova/super-warp/resume?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ sessionId, pause }),
      });
    },
    finishSuperWarp(sessionId: string, answers: Record<number, Record<string, string>>, locale: string) {
      return request<{
        score: number;
        expired?: boolean;
        hub: SuperNovaHubSummary;
        review?: QuestionReview[];
      }>(
        `/api/v1/super-nova/super-warp/finish?locale=${locale}`,
        { method: "POST", body: JSON.stringify({ sessionId, answers }) }
      );
    },

    // Phase 3: Planet Stories
    getStoryPlanets(locale: string) {
      return request<{ planets: PlanetWorld[] }>(`/api/v1/stories/planets?locale=${locale}`);
    },
    openStoryChapter(code: string, locale: string) {
      return request<StoryChapterViewer>(
        `/api/v1/stories/chapters/${encodeURIComponent(code)}?locale=${locale}`
      );
    },
    unlockStoryChapter(code: string, locale: string) {
      return request<StoryChapterViewer>(
        `/api/v1/stories/chapters/${encodeURIComponent(code)}/unlock?locale=${locale}`,
        { method: "POST" }
      );
    },
    bookmarkStoryPage(code: string, page: number) {
      return request<{ ok: boolean }>(`/api/v1/stories/chapters/${encodeURIComponent(code)}/bookmark`, {
        method: "PATCH",
        body: JSON.stringify({ page }),
      });
    },

    // Phase 3: Customization, Astro Buddy, Showcase & Daily Star Badges
    getCustomizationOptions(locale: string) {
      return request<{
        buddy: AstroBuddyConfig;
        buddySaved: boolean;
        avatarPacks: AvatarPack[];
        colors: string[];
        adjectives: string[];
      }>(`/api/v1/customization/options?locale=${locale}`);
    },
    saveAstroBuddy(config: AstroBuddyConfig) {
      return request<AstroBuddyConfig>("/api/v1/customization/buddy", {
        method: "PUT",
        body: JSON.stringify(config),
      });
    },
    getGalaxyShowcase(grade: number) {
      return request<{ entries: ShowcaseEntry[] }>(`/api/v1/showcase?grade=${grade}`);
    },
    getDailyBadgesCalendar(month: string, locale: string) {
      return request<{ cards: DailyBadgeCard[] }>(
        `/api/v1/badges/calendar?${month ? `month=${encodeURIComponent(month)}&` : ""}locale=${locale}`
      );
    },
    recoverDailyBadge(date: string, locale: string) {
      return request<DailyBadgeCard>(`/api/v1/badges/recover?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ date }),
      });
    },

    // Phase 3: Star Duels & Star Crew
    getDuelLobby(locale: string) {
      return request<DuelLobby>(`/api/v1/duels/lobby?locale=${locale}`);
    },
    startDuel(mode: "CLASSMATE" | "CREW" | "RANDOM", opponentId: string | undefined, locale: string) {
      return request<{ duel: DuelRecord; energyLeft: number }>(`/api/v1/duels/start?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ mode, opponentId }),
      });
    },
    acceptDuel(id: string, locale: string) {
      return request<DuelRecord>(`/api/v1/duels/${encodeURIComponent(id)}/accept?locale=${locale}`, {
        method: "POST",
      });
    },
    submitDuel(id: string, answers: Record<number, Record<string, string>>, locale: string) {
      return request<DuelRecord>(`/api/v1/duels/${encodeURIComponent(id)}/submit?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ answers }),
      });
    },
    getDuelReview(id: string, locale: string) {
      return request<{ state: "READY" | "WAITING"; questions: QuestionReview[] }>(
        `/api/v1/duels/${encodeURIComponent(id)}/review?locale=${locale}`
      );
    },
    getStarCrew(grade: number) {
      return request<StarCrewView>(`/api/v1/crew?grade=${grade}`);
    },
    joinStarCrew(crewCode: string, grade: number) {
      return request<StarCrewView>(`/api/v1/crew/join?grade=${grade}`, {
        method: "POST",
        body: JSON.stringify({ crewCode }),
      });
    },
    leaveStarCrew(grade: number) {
      return request<StarCrewView>(`/api/v1/crew/leave?grade=${grade}`, { method: "POST" });
    },

    // Phase 3: Galaxy Leaderboards, Cosmic Events, Notifications & Bonus Gift
    getLeaderboardChallenges(locale: string) {
      return request<{ challenges: ChallengeMeta[] }>(
        `/api/v1/leaderboards/challenges?locale=${locale}`
      );
    },
    getLeaderboardBoard(
      challenge: string,
      opts: { scope: string; filterGrade: number; viewMode: string; locale: string }
    ) {
      return request<LeaderboardBoard>(
        `/api/v1/leaderboards/${encodeURIComponent(challenge)}?scope=${opts.scope}&filterGrade=${opts.filterGrade}&viewMode=${opts.viewMode}&locale=${opts.locale}`
      );
    },
    getNotifications() {
      return request<{ items: NotificationItem[] }>("/api/v1/notifications");
    },
    markNotificationsRead(ids: string[]) {
      return request<{ ok: boolean }>("/api/v1/notifications/read", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
    },
    getBonusGift() {
      return request<BonusGiftStatus>("/api/v1/bonus-gift");
    },
    claimBonusGift() {
      return request<BonusGiftStatus>("/api/v1/bonus-gift/claim", { method: "POST" });
    },
    getEventsHub(locale: string) {
      return request<EventsHub>(`/api/v1/events/hub?locale=${locale}`);
    },
    startSundayMeteor(locale: string) {
      return request<{ sessionId: string; questions: RenderedQuestion[] }>(
        `/api/v1/events/sunday-meteor/start?locale=${locale}`,
        { method: "POST" }
      );
    },
    submitSundayMeteor(sessionId: string, answers: Record<number, Record<string, string>>, locale: string) {
      return request<{ sessionId: string; correct: number; total: number; rewardSp: number }>(
        `/api/v1/events/sunday-meteor/submit?locale=${locale}`,
        { method: "POST", body: JSON.stringify({ sessionId, answers }) }
      );
    },
    submitCreatorChallenge(title: string, summary: string, locale: string) {
      return request<CreatorSubmission>(`/api/v1/events/creator-challenge/submit?locale=${locale}`, {
        method: "POST",
        body: JSON.stringify({ title, summary }),
      });
    },

    // Phase 4: Brain Galaxy
    getBrainGalaxyHub(locale: string) {
      return request<BrainGalaxyHub>(`/api/v1/brain-galaxy/hub?locale=${encodeURIComponent(locale)}`);
    },
    enterBrainGalaxyGame(gameId: string, locale: string) {
      return request<BrainGalaxyEnterResponse>(
        `/api/v1/brain-galaxy/games/${encodeURIComponent(gameId)}/enter?locale=${encodeURIComponent(locale)}`,
        { method: "POST" }
      );
    },
    sendBrainGalaxyHeartbeat(
      input: { gameId: string; elapsedSec: number; sessionId?: string; final?: boolean; exit?: boolean },
      opts?: { keepalive?: boolean }
    ) {
      return request<BrainGalaxyHeartbeat>("/api/v1/brain-galaxy/heartbeat", {
        method: "POST",
        body: JSON.stringify(input),
        ...(opts?.keepalive ? { keepalive: true } : {}),
      });
    },
    exitBrainGalaxySession(sessionId: string, opts?: { keepalive?: boolean }) {
      return request<BrainGalaxyHeartbeat>(
        `/api/v1/brain-galaxy/sessions/${encodeURIComponent(sessionId)}/exit`,
        { method: "POST", ...(opts?.keepalive ? { keepalive: true } : {}) }
      );
    },
    submitBrainGalaxyScore(
      gameId: string,
      input: { score?: number; sessionId?: string; moves?: BrainGalaxyGameMove[] }
    ) {
      return request<BrainGalaxyScoreResponse>(
        `/api/v1/brain-galaxy/games/${encodeURIComponent(gameId)}/score`,
        { method: "POST", body: JSON.stringify(input) }
      );
    },

    // Phase 4: Teacher & School Portal
    getTeacherClasses() {
      return request<{ classes: Classroom[] }>("/api/v1/teacher/classes");
    },
    createTeacherClass(payload: { schoolName: string; name: string; grade: number }) {
      return request<Classroom>("/api/v1/teacher/classes", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    importTeacherCSV(classId: string, csvContent: string) {
      return request<CSVImportReport>(
        `/api/v1/teacher/classes/${encodeURIComponent(classId)}/import-csv`,
        { method: "POST", body: JSON.stringify({ csvContent }) }
      );
    },
    reissueTeacherStudentCredential(classId: string, studentId: string) {
      return request<StudentCredentialResult>(
        `/api/v1/teacher/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studentId)}/reissue-credentials`,
        { method: "POST" }
      );
    },
    getTeacherClassHeatmap(classId: string, locale?: string) {
      const qs = locale ? `?locale=${encodeURIComponent(locale)}` : "";
      return request<{ cells: TopicHeatmapCell[]; assignments: BulkAssignmentRecord[] }>(
        `/api/v1/teacher/classes/${encodeURIComponent(classId)}/heatmap${qs}`
      );
    },
    createTeacherBulkAssignment(
      classId: string,
      payload: { title: string; dueDate: string; skillCodes: string[]; questionCount: number }
    ) {
      return request<BulkAssignmentRecord>(
        `/api/v1/teacher/classes/${encodeURIComponent(classId)}/assignments`,
        { method: "POST", body: JSON.stringify(payload) }
      );
    },
    runAnnualRollover(academicYear: number, schoolId?: string) {
      return request<components["schemas"]["RolloverResult"]>(
        "/api/v1/teacher/rollover",
        { method: "POST", body: JSON.stringify({ academicYear, schoolId }) }
      );
    },

    // Admin: B2B School Onboarding
    getAdminSchools() {
      return request<{ schools: AdminSchoolSummary[] }>("/api/v1/admin/schools");
    },
    createAdminSchool(payload: CreateAdminSchoolPayload) {
      return request<AdminSchoolSummary>("/api/v1/admin/schools", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    addAdminSchoolMember(schoolId: string, payload: AddAdminSchoolMemberPayload) {
      return request<AdminSchoolMemberResult>(
        `/api/v1/admin/schools/${encodeURIComponent(schoolId)}/members`,
        { method: "POST", body: JSON.stringify(payload) }
      );
    },
    revokeAdminSchoolMember(schoolId: string, userId: string) {
      return request<void>(
        `/api/v1/admin/schools/${encodeURIComponent(schoolId)}/members/${encodeURIComponent(userId)}`,
        { method: "DELETE" }
      );
    },

    // Phase 4: Admin & Content CMS
    getAdminCmsOverview() {
      return request<AdminCmsOverviewDTO>("/api/v1/admin/cms/overview");
    },
    saveCmsQuestion(q: CMSQuestion) {
      const { id, code, grade, skillCode, difficulty, stemEn, stemId, hintEn, hintId,
        correctAnswer, solutionStepEn, solutionStepId } = q;
      return request<CMSQuestion>("/api/v1/admin/cms/questions", {
        method: "POST",
        body: JSON.stringify({ id, code, grade, skillCode, difficulty, stemEn, stemId, hintEn,
          hintId, correctAnswer, solutionStepEn, solutionStepId }),
      });
    },
    submitCmsForReview(id: string) {
      return request<CMSQuestion>(`/api/v1/admin/cms/questions/${encodeURIComponent(id)}/submit-review`, {
        method: "POST",
      });
    },
    reviewCmsQuestion(id: string, input: EditorialReviewInputDTO) {
      return request<CMSQuestion>(`/api/v1/admin/cms/questions/${encodeURIComponent(id)}/review`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    publishCmsQuestion(id: string) {
      return request<CMSQuestion>(`/api/v1/admin/cms/questions/${encodeURIComponent(id)}/publish`, {
        method: "POST",
      });
    },
    previewCmsGenerator(templateCode: string, seed: string) {
      return request<{ en: RenderedQuestion; id: RenderedQuestion }>(
        `/api/v1/admin/cms/generator/preview?templateCode=${encodeURIComponent(templateCode)}&seed=${encodeURIComponent(seed)}`
      );
    },
    submitHelpFeedback(input: { locale: "en" | "id"; message: string }) {
      return request<HelpFeedbackReceipt>("/api/v1/help/feedback", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    reportQuestion(input: QuestionReportInput) {
      return request<HelpFeedbackReceipt>("/api/v1/help/question-reports", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    getHelpTickets() {
      return request<{ tickets: HelpTicketSummaryDTO[] }>("/api/v1/help/tickets", {
        method: "GET",
      });
    },
    getHelpTicket(id: string) {
      return request<HelpTicketDetailDTO>(
        `/api/v1/help/tickets/${encodeURIComponent(id)}`,
        { method: "GET" }
      );
    },
    replyHelpTicket(id: string, input: HelpTicketReplyInput) {
      return request<HelpTicketDetailDTO>(
        `/api/v1/help/tickets/${encodeURIComponent(id)}/replies`,
        { method: "POST", body: JSON.stringify(input) }
      );
    },
    getAdminSupportTickets(filters?: SupportTicketFilters) {
      const sp = new URLSearchParams();
      if (filters?.status) sp.set("status", filters.status);
      if (filters?.category) sp.set("category", filters.category);
      if (filters?.locale) sp.set("locale", filters.locale);
      if (filters?.priority) sp.set("priority", filters.priority);
      const qs = sp.toString();
      return request<{ tickets: SupportTicketDTO[] }>(
        `/api/v1/admin/help/tickets${qs ? `?${qs}` : ""}`,
        { method: "GET" }
      );
    },
    replyAdminSupportTicket(id: string, input: SupportTicketMessageInput) {
      return request<SupportTicketDTO>(
        `/api/v1/admin/help/tickets/${encodeURIComponent(id)}/messages`,
        { method: "POST", body: JSON.stringify(input) }
      );
    },
    createCmsFeedback(input: { questionCode: string; locale: "en" | "id"; message: string }) {
      return request<FeedbackTicket>("/api/v1/admin/cms/feedback", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    triageCmsFeedback(id: string, status: "OPEN" | "IN_REVIEW" | "RESOLVED", resolutionNote?: string) {
      return request<FeedbackTicket>(`/api/v1/admin/cms/feedback/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status, resolutionNote: resolutionNote?.trim() || undefined }),
      });
    },

    // Phase 4: TTS Pipeline
    getTtsStatus() {
      return request<TTSStatusDTO>("/api/v1/tts/status");
    },
    getTtsMetrics() {
      return request<TTSMetricsDTO>("/api/v1/tts/metrics");
    },
    synthesizeTts(text: string, locale: "en" | "id") {
      return request<TTSSynthesizeResult>("/api/v1/tts/synthesize", {
        method: "POST",
        body: JSON.stringify({ text, locale }),
      });
    },

    // Phase 5: Billing, Subscriptions & Privacy (UU PDP / COPPA)
    getBillingPlans(locale: string) {
      return request<{ billingEnabled: boolean; plans: PlanTier[] }>(
        `/api/v1/billing/plans?locale=${locale}`
      );
    },
    getBillingSubscription(locale: string) {
      return request<SubscriptionView>(`/api/v1/billing/subscription?locale=${locale}`);
    },
    createBillingCheckout(
      payload: { planCode: string; currency: "IDR" | "USD"; paymentMethod: string },
      asRole?: string
    ) {
      return request<CheckoutSession>("/api/v1/billing/checkout", {
        method: "POST",
        headers: asRole ? { "X-Role": asRole } : undefined,
        body: JSON.stringify(payload),
      });
    },
    sendBillingWebhook(payload: {
      provider: "midtrans" | "xendit" | "stripe";
      rawBody: string;
      timestampHeader?: string;
      signatureHeader?: string;
      stripeSignature?: string;
    }) {
      const headers: Record<string, string> = {};
      if (payload.timestampHeader) headers["X-Webhook-Timestamp"] = payload.timestampHeader;
      if (payload.signatureHeader) headers["X-Webhook-Signature"] = payload.signatureHeader;
      if (payload.stripeSignature) headers["Stripe-Signature"] = payload.stripeSignature;
      return request<{ wasDuplicate: boolean; subscription: SubscriptionView }>(
        `/api/v1/billing/webhooks/${encodeURIComponent(payload.provider)}`,
        { method: "POST", headers, body: payload.rawBody }
      );
    },
    toggleSubscriptionRenew(autoRenew: boolean) {
      return request<SubscriptionView>("/api/v1/billing/subscription/renew", {
        method: "PATCH",
        body: JSON.stringify({ autoRenew }),
      });
    },
    exportPrivacyData(otpCode?: string) {
      return request<PrivacyExportBundle>("/api/v1/privacy/export", {
        method: "GET",
        headers: otpCode ? { "X-Parent-OTP": otpCode } : undefined,
      });
    },
    erasePrivacyData(otpCode?: string) {
      return request<ErasureReceipt>("/api/v1/privacy/erasure", {
        method: "DELETE",
        headers: otpCode ? { "X-Parent-OTP": otpCode } : undefined,
      });
    },
  };
}
