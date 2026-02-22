import { v4 as uuid } from "uuid";

export type PlanBlock = {
  title: string;
  timeframe: string;
  focus: string;
  actions: string[];
};

export type Profile = {
  name: string;
  gender?: string;
  age?: string;
  cigarettesPerDay: number;
  quitDate?: string;
  triggers: string[];
  motivation?: string;
};

export type Cadence = {
  type: "daily" | "3-day" | "weekly" | "2-day";
  days?: number;
  rationale?: string;
};

export type IntakeQuestion = {
  key: string;
  label: string;
  placeholder?: string;
  multiline?: boolean;
  required?: boolean;
  options: string[];
};

export type FeedbackQuestion = {
  id: string;
  prompt: string;
  required?: boolean;
  options: string[];
};

export type CravingBreaker = { label: string; detail: string; color?: string };

export type PlanResponse = {
  id: string;
  summary: string;
  plan: PlanBlock[];
  savings?: number;
  batchDeadline?: string;
  status?: "inactive" | "active" | "expired";
  cadence?: Cadence;
  stage?: "early" | "mid" | "late";
  feedbackQuestions?: FeedbackQuestion[];
  intakeQuestions?: IntakeQuestion[];
  cravingBreakers?: CravingBreaker[];
  profile?: Profile;
};

export type PlanService = {
  getExistingPlan(): PlanResponse | null;
  generatePlan(
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
  ): PlanResponse;
  generateNextFromFeedback(params: {
    profile: Partial<Profile>;
    intakeQuestions?: IntakeQuestion[];
    completion?: { done: number; total: number };
    answers?: Record<string, string>;
  }): PlanResponse;
  setStatus(params: {
    id: string;
    status: "inactive" | "active" | "expired";
  }): PlanResponse | null;
};

export const intakeQuestionService = {
  getBaseQuestions: (): IntakeQuestion[] =>
    baseIntakeQuestions.map((q) => ({ ...q })),
  getAiExtras: (count = 3): IntakeQuestion[] => pickAiExtraQuestions(count),
};

// Base intake questions shown to every user.
const baseIntakeQuestions: IntakeQuestion[] = [
  {
    key: "gender",
    label: "Gender",
    placeholder: "male / female / non-binary",
    required: true,
    options: ["Male", "Female", "Prefer not to say"],
  },
  {
    key: "age",
    label: "Age",
    placeholder: "e.g. 32",
    required: true,
    options: ["18-24", "25-34", "35-44", "45-54", "55+"],
  },
  {
    key: "cigsPerDay",
    label: "Cigarettes / day",
    placeholder: "10",
    required: true,
    options: ["<5", "5-10", "11-15", "16-20", "21+"],
  },
  {
    key: "quitDate",
    label: "Quit date",
    placeholder: "Select a date",
    required: true,
    options: ["In 7 days", "In 14 days", "In 21 days", "In 30 days"],
  },
];

// Pool of AI extra questions; randomized per request while backend is mocked.
const aiExtraQuestionPool: IntakeQuestion[] = [
  {
    key: "triggers",
    label: "Biggest triggers",
    placeholder: "coffee, commute, after meals",
    required: true,
    options: [
      "Coffee / tea",
      "Commute",
      "After meals",
      "Stress moments",
      "Social / friends",
    ],
  },
  {
    key: "motivation",
    label: "Why are you quitting?",
    placeholder: "run 5K, play with kids, save money",
    multiline: true,
    required: true,
    options: [
      "Family / kids",
      "Health",
      "Fitness goal",
      "Save money",
      "Career",
    ],
  },
  {
    key: "stress",
    label: "Stress moments",
    placeholder: "late nights, deadlines, arguments",
    required: true,
    options: ["Deadlines", "Late nights", "Conflict", "Loneliness", "Boredom"],
  },
  {
    key: "support",
    label: "Who supports you?",
    placeholder: "partner, friend, coworker",
    required: true,
    options: ["Partner", "Family", "Friend", "Coworker", "Support group"],
  },
  {
    key: "reward",
    label: "Small rewards",
    placeholder: "movie night, new book, takeaway",
    required: true,
    options: ["Movie night", "New book", "Takeaway", "Massage", "Day trip"],
  },
  {
    key: "replacement",
    label: "Preferred replacements",
    placeholder: "tea, gum, mints, walk",
    required: true,
    options: ["Tea", "Gum", "Mints", "Walk", "Water"],
  },
];

const pickAiExtraQuestions = (count = 3): IntakeQuestion[] => {
  const shuffled = [...aiExtraQuestionPool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const target = Math.min(Math.max(count, 2), aiExtraQuestionPool.length);
  return shuffled.slice(0, target).map((q) => ({ ...q }));
};

const defaultIntakeQuestions = (): IntakeQuestion[] => [
  ...baseIntakeQuestions.map((q) => ({ ...q })),
  ...pickAiExtraQuestions(),
];

const feedbackQuestionPool: FeedbackQuestion[] = [
  {
    id: "craving-shift",
    prompt: "How did cravings change today?",
    required: true,
    options: [
      "Much worse",
      "Slightly worse",
      "Same",
      "Slightly better",
      "Much better",
    ],
  },
  {
    id: "hardest-moment",
    prompt: "What was the hardest moment?",
    required: true,
    options: [
      "Morning",
      "Afternoon",
      "Evening",
      "Late night",
      "No hard moments",
    ],
  },
  {
    id: "replacement",
    prompt: "Which replacement or coping tactic worked best?",
    required: true,
    options: [
      "Deep breathing",
      "Gum/lozenge",
      "Walk",
      "Call a friend",
      "Cold water",
    ],
  },
  {
    id: "mood-energy",
    prompt: "Mood or sleep changes?",
    required: true,
    options: [
      "Much worse",
      "A bit worse",
      "No change",
      "A bit better",
      "Much better",
    ],
  },
  {
    id: "triggers",
    prompt: "Any new triggers show up?",
    options: ["None", "Work stress", "Social", "After meals", "Commute"],
  },
  {
    id: "confidence",
    prompt: "How confident are you for tomorrow?",
    options: ["1-3", "4-5", "6-7", "8-9", "10"],
  },
  {
    id: "urge-time",
    prompt: "When were urges strongest today?",
    required: true,
    options: ["Morning", "Afternoon", "Evening", "Night", "No urges"],
  },
  {
    id: "support",
    prompt: "Did support from others help today?",
    required: true,
    options: ["No", "A little", "Somewhat", "A lot", "Did not seek support"],
  },
  {
    id: "reward",
    prompt: "What small reward will you set for tomorrow?",
    required: true,
    options: [
      "Treat/meal",
      "Relax time",
      "Buy small item",
      "Activity",
      "Call friend",
    ],
  },
];

const pickFeedbackQuestions = (): FeedbackQuestion[] => {
  const shuffled = [...feedbackQuestionPool].sort(() => Math.random() - 0.5);
  const target = Math.max(3, Math.min(5, Math.floor(Math.random() * 3) + 3)); // 3-5 questions
  return shuffled
    .slice(0, Math.min(target, feedbackQuestionPool.length))
    .map((q) => ({ ...q, required: q.required ?? true }));
};

// Export-friendly alias if callers want the raw pool (non-randomized)
const feedbackQuestions = feedbackQuestionPool;

const cravingBreakerPool: CravingBreaker[] = [
  {
    label: "Box breathing",
    detail: "4 in / 4 hold / 4 out / 4 hold × 5",
    color: "#0f766e",
  },
  {
    label: "Replace ritual",
    detail: "Swap cigarette with hot tea + 10 pushups",
    color: "#1c2d35",
  },
  {
    label: "Distraction",
    detail: "Call a friend for 90 seconds",
    color: "#113d4a",
  },
  {
    label: "Cold water reset",
    detail: "Splash face + drink a glass of cold water",
    color: "#0b4f6c",
  },
  {
    label: "Chew & walk",
    detail: "Sugar-free gum while a 5-minute brisk walk",
    color: "#14532d",
  },
  {
    label: "Grounding 5-4-3-2-1",
    detail: "Name 5 things you see, 4 feel, 3 hear, 2 smell, 1 taste",
    color: "#312e81",
  },
  {
    label: "Wall sit challenge",
    detail: "Hold a wall sit for 45–60 seconds to burn the urge",
    color: "#7c2d12",
  },
  {
    label: "Pep talk note",
    detail: "Read your why aloud twice, then text a friend",
    color: "#064e3b",
  },
  {
    label: "Swap hands",
    detail: "Use your non-dominant hand for routine tasks for 2 minutes",
    color: "#1e293b",
  },
  {
    label: "Sour snap",
    detail: "Eat a sour candy to interrupt the craving loop",
    color: "#581c87",
  },
];

// Export-friendly alias if callers want the raw pool (non-randomized)
const cravingBreakers = cravingBreakerPool;

// Larger pool so each batch feels varied; in production this can be replaced with AI output.
const planPool: PlanBlock[] = [
  {
    title: "Prime your space",
    timeframe: "Today",
    focus: "Remove friction and set the tone for quitting.",
    actions: [
      "Clear ashtrays, lighters, and spare packs from sight.",
      "Set a 3-minute box-breathing timer on your phone.",
      "Write a sticky note with your why and place it near your usual trigger.",
    ],
  },
  {
    title: "Stabilize cravings",
    timeframe: "Next few days",
    focus: "Swap cigarettes with quick replacements and track urges.",
    actions: [
      "Swap two cigarettes with gum or herbal tea.",
      "Text a friend after your toughest trigger.",
      "Log each craving with a 1-10 score to spot patterns.",
    ],
  },
  {
    title: "Lock in the habit",
    timeframe: "This week",
    focus: "Layer positive cues and small wins to stay on track.",
    actions: [
      "Start mornings with an 8-minute brisk walk.",
      "Plan a small reward if you stay on pace.",
      "Journal one line each night: craving level and what helped most.",
    ],
  },
  {
    title: "Social script",
    timeframe: "Before your next hangout",
    focus: "Handle offers smoothly without overthinking.",
    actions: [
      "Practice a 4-sentence decline script in the mirror.",
      "Pick a non-alcoholic drink to keep your hands busy.",
      "Text a friend to back you up if cravings spike.",
    ],
  },
  {
    title: "Sleep & stress reset",
    timeframe: "Tonight",
    focus: "Reduce stress spikes that trigger cravings.",
    actions: [
      "Set a 20-minute wind-down: stretch + warm shower + no screens.",
      "Prep a chamomile tea in place of the last cigarette.",
      "Lay out clothes for a morning walk to start fast.",
    ],
  },
  {
    title: "Food & hydration",
    timeframe: "Daily",
    focus: "Keep blood sugar stable to blunt urges.",
    actions: [
      "Drink 2 glasses of water when a craving hits.",
      "Carry nuts or fruit to avoid crash cravings.",
      "Avoid skipping breakfast; add protein to your first meal.",
    ],
  },
  {
    title: "Micro-rewards",
    timeframe: "End of day",
    focus: "Tie small wins to immediate rewards.",
    actions: [
      "Transfer RM10 per skipped cigarette into a fun jar.",
      "Queue a favorite 10-minute show after your hardest trigger window.",
      "Mark a calendar with a green tick for every smoke-free block.",
    ],
  },
  {
    title: "Movement break",
    timeframe: "When urge spikes",
    focus: "Use motion to blunt cravings fast.",
    actions: [
      "Do a 90-second wall sit or 15 squats.",
      "Step outside for a 5-minute brisk walk while breathing 4-4-4.",
      "Stretch shoulders and neck to discharge tension.",
    ],
  },
  {
    title: "Trigger audit",
    timeframe: "Weekend",
    focus: "Find your top 3 triggers and plan counters.",
    actions: [
      "List time, place, and feeling for last 5 cravings.",
      "Circle the top three patterns.",
      "Write one counter-move for each and pin it somewhere visible.",
    ],
  },
  {
    title: "Identity shift",
    timeframe: "This week",
    focus: "Reinforce the non-smoker identity.",
    actions: [
      "Tell one person you trust about your quit date and why.",
      "Change your lock screen to your why statement.",
      "Schedule a small celebration 7 days after quit day.",
    ],
  },
  {
    title: "Morning anchor",
    timeframe: "Daily",
    focus: "Start the day with momentum.",
    actions: [
      "Drink water before coffee to blunt cravings.",
      "Step outside for sunlight within 30 minutes of waking.",
      "Do 10 squats while the kettle boils.",
    ],
  },
  {
    title: "Commute armor",
    timeframe: "Next commute",
    focus: "Replace the cigarette ritual while traveling.",
    actions: [
      "Carry mints and water in easy reach.",
      "Queue a 5-minute podcast segment as a craving shield.",
      "Text your why to yourself before starting the engine.",
    ],
  },
  {
    title: "Desk detox",
    timeframe: "Today",
    focus: "Cut boredom-trigger loops at work.",
    actions: [
      "Set an hourly 90-second stretch timer.",
      "Replace smoke breaks with a lap around the floor.",
      "Keep a stress ball or fidget within reach.",
    ],
  },
  {
    title: "Evening wind-down",
    timeframe: "Tonight",
    focus: "Reduce late-night urges.",
    actions: [
      "No screens 20 minutes before bed; read instead.",
      "Brew herbal tea where the last cigarette used to happen.",
      "Write a 1-line win from the day.",
    ],
  },
  {
    title: "Social armor",
    timeframe: "Before next meetup",
    focus: "Handle peer offers with ease.",
    actions: [
      "Plan a default drink and snack to keep hands busy.",
      "Prep a one-liner decline you can say confidently.",
      "Ask a friend to back you up if someone insists.",
    ],
  },
  {
    title: "Money motivator",
    timeframe: "End of week",
    focus: "Tie savings to something tangible.",
    actions: [
      "Move RM10 per skipped cigarette into a visible savings jar.",
      "Pick a small reward for 7 smoke-free days.",
      "Share your savings screenshot with a friend.",
    ],
  },
  {
    title: "Trigger rehearsal",
    timeframe: "Tomorrow",
    focus: "Practice responses before triggers hit.",
    actions: [
      "List your top 3 triggers and a counter for each.",
      "Role-play one scenario aloud for 60 seconds.",
      "Stick the list somewhere you will see it.",
    ],
  },
  {
    title: "Micro-movement",
    timeframe: "When urge spikes",
    focus: "Use quick motion to reset urges.",
    actions: [
      "20 jumping jacks or a 60-second plank.",
      "Take stairs up/down 2 flights if available.",
      "Slow 4-7-8 breaths while walking.",
    ],
  },
  {
    title: "Hydrate & stabilize",
    timeframe: "Daily",
    focus: "Prevent blood sugar dips that trigger cravings.",
    actions: [
      "Carry a water bottle; sip when a craving starts.",
      "Add protein to breakfast to avoid mid-morning dips.",
      "Keep nuts or fruit handy for quick fuel.",
    ],
  },
  {
    title: "Stress circuit breaker",
    timeframe: "When stressed",
    focus: "Swap the smoke with decompression.",
    actions: [
      "2-minute box breathing before reacting.",
      "Step outside and name 3 things you see and hear.",
      "Queue a calming playlist and walk a block.",
    ],
  },
  {
    title: "Sleep protection",
    timeframe: "Tonight",
    focus: "Guard sleep to lower cravings tomorrow.",
    actions: [
      "Set a consistent bedtime alarm.",
      "No nicotine 90 minutes before bed; herbal tea instead.",
      "Dark, cool room; charge phone outside the bedroom.",
    ],
  },
];

const stageFromDays = (daysRemaining: number): "early" | "mid" | "late" => {
  if (Number.isNaN(daysRemaining)) return "mid";
  if (daysRemaining > 14) return "early";
  if (daysRemaining >= 7) return "mid";
  return "late";
};

const cadencePool: Cadence[] = [
  { type: "daily", rationale: "Tight window; daily nudges keep you on track." },
  { type: "3-day", days: 3, rationale: "Heavier use; adjust every 3 days." },
  { type: "weekly", days: 7, rationale: "Steady rhythm with weekly resets." },
  {
    type: "2-day",
    days: 2,
    rationale: "Check in every 2 days to tune actions.",
  },
];

const pickCadence = (
  cigarettesPerDay: number,
  daysRemaining: number,
): Cadence => {
  const candidates = cadencePool.filter((c) => {
    if (c.type === "3-day") return cigarettesPerDay > 12;
    if (c.type === "daily")
      return daysRemaining <= 7 || Number.isNaN(daysRemaining);
    if (c.type === "weekly") return daysRemaining > 7;
    return true;
  });
  const pool = candidates.length ? candidates : cadencePool;
  return pool[Math.floor(Math.random() * pool.length)];
};

const cadenceDeadlineDays = (cadence: Cadence): number => {
  if (cadence.type === "daily") return 1;
  if (cadence.type === "2-day") return 2;
  if (cadence.type === "3-day") return 3;
  if (cadence.type === "weekly") return 7;
  return cadence.days || 2;
};

const computeBatchDeadline = (cadence: Cadence): string => {
  const days = Math.max(1, cadenceDeadlineDays(cadence));
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + days);
  return now.toISOString();
};

const statusFromDeadline = (
  deadlineIso: string,
): "inactive" | "active" | "expired" => {
  if (!deadlineIso) return "inactive";
  const deadline = new Date(deadlineIso).getTime();
  if (Number.isNaN(deadline)) return "inactive";
  return Date.now() >= deadline ? "expired" : "active";
};

const pickPlanBlocks = (): PlanBlock[] => {
  const shuffled = [...planPool].sort(() => Math.random() - 0.5);
  const target = Math.max(3, Math.min(8, Math.floor(Math.random() * 6) + 4)); // 4-9 blocks
  return shuffled.slice(0, Math.min(target, planPool.length));
};

const pickCravingBreakers = (): CravingBreaker[] => {
  const shuffled = [...cravingBreakerPool].sort(() => Math.random() - 0.5);
  const target = Math.max(2, Math.min(4, Math.floor(Math.random() * 3) + 2)); // 2-4 breakers
  return shuffled.slice(0, Math.min(target, cravingBreakerPool.length));
};

const friendlyCadence = (cadence: Cadence) => {
  if (cadence.type === "daily") return "daily check-ins";
  if (cadence.type === "3-day") return "every 3 days";
  if (cadence.type === "2-day") return "every 2 days";
  if (cadence.type === "weekly") return "weekly refresh";
  return cadence.type;
};

const friendlyStage = (stage: "early" | "mid" | "late") => {
  if (stage === "early") return "early quit focus";
  if (stage === "mid") return "staying steady";
  return "lock-in mode";
};

const planSummary = (
  profile: Profile,
  stage: "early" | "mid" | "late",
  cadence: Cadence,
) => {
  const name = profile.name || "You";
  const triggerLabel = profile.triggers.join(", ") || "your usual triggers";
  const cadenceLabel = friendlyCadence(cadence);
  const stageLabel = friendlyStage(stage);
  const savings = Math.max(0, Math.round(profile.cigarettesPerDay * 7 * 0.8));
  const options = [
    `${name}, your next set is tuned for ${stageLabel} with ${cadenceLabel}. Focus: ${triggerLabel}.`,
    `${name}, we set a ${cadenceLabel} rhythm to tackle ${triggerLabel}. Stage: ${stageLabel}.`,
    `${name}, this batch leans on ${cadenceLabel} check-ins to stay ahead of ${triggerLabel}.`,
    `${name}, ${stageLabel} mode with ${cadenceLabel} and an eye on ${triggerLabel}. ~RM${savings} weekly saved.`,
    `${name}, fresh steps queued. ${cadenceLabel}, stage: ${stageLabel}, focus: ${triggerLabel}.`,
  ];
  return options[Math.floor(Math.random() * options.length)];
};

const computeDaysRemaining = (quitDate?: string) => {
  if (!quitDate) return Number.NaN;
  const parsed = new Date(quitDate);
  if (Number.isNaN(parsed.getTime())) return Number.NaN;
  const now = new Date();
  const diff = parsed.getTime() - now.getTime();
  return Math.max(0, Math.round(diff / (1000 * 60 * 60 * 24)));
};

const buildPlanResponse = (
  profile: Profile,
  intakeQuestions?: IntakeQuestion[],
): PlanResponse => {
  const daysRemaining = computeDaysRemaining(profile.quitDate);
  const stage = stageFromDays(daysRemaining);
  const cadence = pickCadence(profile.cigarettesPerDay, daysRemaining);
  const batchDeadline = computeBatchDeadline(cadence);
  const status = statusFromDeadline(batchDeadline);
  const plan = pickPlanBlocks();

  return {
    id: uuid(),
    summary: planSummary(profile, stage, cadence),
    plan,
    savings: profile.cigarettesPerDay * 7 * 0.8,
    batchDeadline,
    status,
    cadence,
    stage,
    feedbackQuestions: pickFeedbackQuestions(),
    intakeQuestions,
    cravingBreakers: pickCravingBreakers(),
    profile,
  };
};

let currentPlan: PlanResponse | null = null;

const parseCigsPerDayInput = (val: unknown): number => {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
  const str = String(val || "").trim();
  const direct = Number(str);
  if (!Number.isNaN(direct) && direct > 0) return direct;
  if (str.includes("-")) {
    const [lo, hi] = str.split("-").map((p) => Number(p.replace(/\D/g, "")));
    if (!Number.isNaN(lo) && !Number.isNaN(hi) && hi >= lo) return hi;
  }
  if (str.startsWith("<")) {
    const num = Number(str.replace(/\D/g, ""));
    if (!Number.isNaN(num) && num > 0) return Math.max(1, num - 1);
  }
  if (str.endsWith("+")) {
    const num = Number(str.replace(/\D/g, ""));
    if (!Number.isNaN(num) && num > 0) return num;
  }
  return 0;
};

const toTriggerArray = (val: unknown): string[] => {
  if (Array.isArray(val)) return val.map((t) => String(t)).filter(Boolean);
  return String(val || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
};

const normalizeProfileInput = (
  input: Partial<Profile>,
  fallback?: Profile | null,
): Profile => {
  const base = fallback || ({} as Profile);
  return {
    name: input.name || base.name || "",
    gender: input.gender || base.gender || "",
    age: input.age || base.age || "",
    cigarettesPerDay:
      typeof input.cigarettesPerDay === "number"
        ? input.cigarettesPerDay
        : parseCigsPerDayInput(input.cigarettesPerDay),
    quitDate: input.quitDate || base.quitDate,
    triggers: toTriggerArray(
      input.triggers?.length ? input.triggers : base.triggers || [],
    ),
    motivation: input.motivation || base.motivation || "",
  };
};

// Mocked implementation; swap this with a real data/AI backed service without changing routes.
const mockPlanService: PlanService = {
  getExistingPlan: () => {
    if (!currentPlan) {
      const profile: Profile = {
        name: "Jamie",
        gender: "female",
        age: "32",
        cigarettesPerDay: 8,
        quitDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10),
        triggers: ["stress", "coffee"],
        motivation: "Feel better and save cash",
      };
      currentPlan = buildPlanResponse(profile, defaultIntakeQuestions());
    }
    return currentPlan;
  },
  generatePlan: (profile, intakeQuestions) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    currentPlan = buildPlanResponse(
      normalized,
      intakeQuestions ?? defaultIntakeQuestions(),
    );
    return currentPlan;
  },
  generateNextFromFeedback: ({ profile, intakeQuestions }) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    currentPlan = buildPlanResponse(
      normalized,
      intakeQuestions ?? defaultIntakeQuestions(),
    );
    return currentPlan;
  },
  setStatus: ({ id, status }) => {
    if (!currentPlan || currentPlan.id !== id) {
      return null;
    }
    currentPlan = { ...currentPlan, status };
    return currentPlan;
  },
};

export const planService: PlanService = mockPlanService;
export { feedbackQuestions, cravingBreakers };
