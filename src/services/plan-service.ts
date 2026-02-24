import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { db } from "../firebase";
import { intakeQuestionService, normalizeProfileInput } from "./plan-engine";
import {
  ActionStatus,
  Cadence,
  CravingBreaker,
  FeedbackQuestion,
  IntakeQuestion,
  PlanBlock,
  PlanResponse,
  PlanService,
  Profile,
} from "./plan-types";

const getPlansCollection = (userId: string) =>
  collection(db, `users/${userId}/plans`);
let currentPlan: PlanResponse | null = null;
let lastIntakeExtrasSignature = "";
let recentIntakeExtraKeys: string[] = [];
let recentIntakeQuestionTexts: string[] = [];

const nowIso = () => new Date().toISOString();
const aiDebugEnabled =
  String(process.env.AI_DEBUG || "").toLowerCase() === "1" ||
  String(process.env.AI_DEBUG || "").toLowerCase() === "true";
const aiDebugFull =
  !process.env.AI_DEBUG_FULL ||
  String(process.env.AI_DEBUG_FULL || "").toLowerCase() === "1" ||
  String(process.env.AI_DEBUG_FULL || "").toLowerCase() === "true";

const fullOrPreview = (value: string, maxPreview = 240) =>
  aiDebugFull ? value : value.slice(0, maxPreview);

const logAi = (event: string, data?: Record<string, unknown>) => {
  if (!aiDebugEnabled) return;
  console.log(`[AI:${event}]`, data || {});
};

type AiPlanShape = {
  summary: string;
  plan: PlanBlock[];
  feedbackQuestions?: FeedbackQuestion[];
  cravingBreakers?: CravingBreaker[];
  batchDurationDays?: number;
  cadence?: Cadence;
  stage?: "early" | "mid" | "late";
};

type AiIntakeExtrasShape = {
  extraQuestions?: IntakeQuestion[];
};

type GeminiConfig = {
  temperature?: number;
  maxOutputTokens?: number;
};

type StageInfo = {
  stage: "early" | "mid" | "late";
  elapsedDays: number;
  remainingDays: number;
  totalDays: number;
};

type BatchWindow = {
  start: Date;
  end: Date;
  totalDays: number;
  isFinalBatch: boolean;
};

const isValidActionStatus = (value: unknown): value is ActionStatus =>
  value === "todo" || value === "done" || value === "snoozed";

const makeActionId = (blockIndex: number, actionIndex: number, title: string) =>
  `${blockIndex}-${actionIndex}-${title}`;

const buildInitialActionStatus = (
  planBlocks: PlanBlock[],
): Record<string, ActionStatus> => {
  const next: Record<string, ActionStatus> = {};
  planBlocks.forEach((block, blockIndex) => {
    block.actions.forEach((_, actionIndex) => {
      next[makeActionId(blockIndex, actionIndex, block.title)] = "todo";
    });
  });
  return next;
};

const sanitizeStatuses = (
  statuses?: Record<string, unknown>,
): Record<string, ActionStatus> => {
  const next: Record<string, ActionStatus> = {};
  if (!statuses) return next;
  Object.entries(statuses).forEach(([key, value]) => {
    if (!key) return;
    if (isValidActionStatus(value)) next[key] = value;
  });
  return next;
};

const hydratePlan = (data: PlanResponse): PlanResponse => {
  return {
    ...data,
    intakeQuestions:
      data.intakeQuestions ?? intakeQuestionService.getBaseQuestions(),
  };
};

const fetchLatestPlan = async (
  userId: string,
): Promise<PlanResponse | null> => {
  const userPlansCollection = getPlansCollection(userId);
  const q = query(userPlansCollection, orderBy("createdAt", "desc"), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const data = snap.docs[0].data() as PlanResponse;
  currentPlan = hydratePlan(data);
  return currentPlan;
};

// Recursively remove all undefined fields from an object (including nested)
function removeUndefinedFields<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map(removeUndefinedFields) as any;
  } else if (obj && typeof obj === "object") {
    const result: any = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        result[key] = removeUndefinedFields(value);
      }
    }
    return result;
  }
  return obj;
}

const persistPlan = async (plan: PlanResponse): Promise<PlanResponse> => {
  const userPlansCollection = getPlansCollection(plan.userId);
  const docRef = doc(userPlansCollection, plan.id);
  const timestamp = nowIso();
  const payload: PlanResponse = {
    ...plan,
    createdAt: plan.createdAt || timestamp,
    updatedAt: timestamp,
  };
  const sanitizedPayload = removeUndefinedFields(payload);
  await setDoc(docRef, sanitizedPayload);
  currentPlan = sanitizedPayload;
  return sanitizedPayload;
};

const persistPlanBestEffort = async (
  plan: PlanResponse,
): Promise<PlanResponse> => {
  // Always sanitize before persisting or returning
  const sanitizedPlan = removeUndefinedFields(plan);
  currentPlan = sanitizedPlan;

  try {
    const persisted = await Promise.race<PlanResponse>([
      persistPlan(sanitizedPlan),
      new Promise<PlanResponse>((_, reject) => {
        setTimeout(() => reject(new Error("Firestore persist timeout")), 4000);
      }),
    ]);
    logAi("persist:success", { id: persisted.id });
    return persisted;
  } catch (err) {
    logAi("persist:failed", {
      id: sanitizedPlan.id,
      message: err instanceof Error ? err.message : String(err),
    });
    return {
      ...sanitizedPlan,
      updatedAt: nowIso(),
    };
  }
};

const extractJsonPayload = (text: string): string | null => {
  const trimmed = text.trim();

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) return fenced[1].trim();

  const firstObject = trimmed.indexOf("{");
  const lastObject = trimmed.lastIndexOf("}");
  if (firstObject >= 0 && lastObject > firstObject) {
    return trimmed.slice(firstObject, lastObject + 1);
  }

  const firstArray = trimmed.indexOf("[");
  const lastArray = trimmed.lastIndexOf("]");
  if (firstArray >= 0 && lastArray > firstArray) {
    return trimmed.slice(firstArray, lastArray + 1);
  }

  return null;
};

const sanitizeJsonText = (jsonLike: string): string => {
  return jsonLike
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/,\s*([}\]])/g, "$1")
    .trim();
};

const toValidDate = (value?: string): Date | null => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const startOfDay = (value: Date): Date => {
  const next = new Date(value);
  next.setHours(0, 0, 0, 0);
  return next;
};

const addDays = (value: Date, days: number): Date => {
  const next = new Date(value);
  next.setDate(next.getDate() + days);
  return next;
};

const formatIsoDate = (value: Date): string => {
  return value.toISOString().slice(0, 10);
};

const formatDdMmYyyy = (value: Date): string => {
  const dd = String(value.getDate()).padStart(2, "0");
  const mm = String(value.getMonth() + 1).padStart(2, "0");
  const yyyy = value.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const diffDays = (from: Date, to: Date): number => {
  const ms = to.getTime() - from.getTime();
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
};

const computeStageInfo = (params: {
  journeyStartAt?: string;
  quitDate?: string;
  forceEarly?: boolean;
}): StageInfo => {
  const now = new Date();
  const start = toValidDate(params.journeyStartAt) ?? now;
  const quit = toValidDate(params.quitDate);

  if (params.forceEarly) {
    const remainingDays = quit ? diffDays(now, quit) : 0;
    const totalDays = quit ? Math.max(1, diffDays(start, quit)) : 1;
    return { stage: "early", elapsedDays: 0, remainingDays, totalDays };
  }

  if (!quit) {
    return { stage: "early", elapsedDays: 0, remainingDays: 0, totalDays: 1 };
  }

  const totalDays = Math.max(1, diffDays(start, quit));
  const elapsedDays = Math.min(totalDays, diffDays(start, now));
  const remainingDays = diffDays(now, quit);

  const ratio = elapsedDays / totalDays;
  let stage: "early" | "mid" | "late" = "early";
  if (ratio >= 0.8 || remainingDays === 0) stage = "late";
  else if (ratio >= 0.2) stage = "mid";

  return { stage, elapsedDays, remainingDays, totalDays };
};

const computeBatchWindow = (params: {
  quitDate?: string;
  previousBatchDeadline?: string;
}): BatchWindow => {
  const today = startOfDay(new Date());
  const quit = toValidDate(params.quitDate);
  const quitDay = quit ? startOfDay(quit) : null;
  const previousDeadline = toValidDate(params.previousBatchDeadline);
  const previousEnd = previousDeadline ? startOfDay(previousDeadline) : null;

  let start = previousEnd ? addDays(previousEnd, 1) : today;
  if (start < today) start = today;

  if (quitDay && start > quitDay) {
    start = quitDay;
  }

  let end = addDays(start, 6);
  if (quitDay && end > quitDay) {
    end = quitDay;
  }

  const totalDays = Math.max(1, diffDays(start, end) + 1);
  const isFinalBatch = Boolean(quitDay && end.getTime() >= quitDay.getTime());

  return { start, end, totalDays, isFinalBatch };
};

const extractDayNumbers = (timeframe: string): number[] => {
  const matches = timeframe.match(/\d+/g) || [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
};

const logCadenceTimeframeFit = (
  cadence: Cadence | undefined,
  planBlocks: PlanBlock[],
  batchDays: number,
) => {
  if (!cadence || !planBlocks.length) return;

  const outOfRange = planBlocks.some((block) => {
    const days = extractDayNumbers(block.timeframe || "");
    return days.some((day) => day < 1 || day > batchDays);
  });

  logAi("cadence:timeframe-fit", {
    cadenceType: cadence.type,
    batchDays,
    blockCount: planBlocks.length,
    outOfRange,
    timeframes: planBlocks.map((block) => block.timeframe),
  });
};

const normalizeBatchDurationDays = (
  requested: number | undefined,
  maxAllowedDays: number,
): number => {
  const asNumber = Number(requested);
  if (!Number.isFinite(asNumber)) {
    return Math.max(1, Math.min(7, maxAllowedDays));
  }
  return Math.max(
    1,
    Math.min(7, Math.min(maxAllowedDays, Math.floor(asNumber))),
  );
};

const getDynamicDurationUpperBound = (
  stageInfo: StageInfo,
  batchWindow: BatchWindow,
): number => {
  const remainingDaysCap =
    stageInfo.remainingDays > 0
      ? stageInfo.remainingDays
      : batchWindow.totalDays;
  return Math.max(1, Math.min(7, batchWindow.totalDays, remainingDaysCap));
};

const cadenceDaysFromType = (type: Cadence["type"] | undefined): number => {
  if (type === "daily") return 1;
  if (type === "2-day") return 2;
  if (type === "3-day") return 3;
  return 7;
};

const normalizeCadenceForBatch = (
  cadence: Cadence | undefined,
  batchTotalDays: number,
): Cadence => {
  const requested = Number(cadence?.days || cadenceDaysFromType(cadence?.type));
  const days = Math.max(
    1,
    Math.min(7, Math.min(batchTotalDays, requested || 1)),
  );
  const type: Cadence["type"] =
    days === 1
      ? "daily"
      : days === 2
        ? "2-day"
        : days === 3
          ? "3-day"
          : "weekly";

  return {
    type,
    days,
    rationale: cadence?.rationale,
  };
};

const applyStrictDateTimeframes = (
  blocks: PlanBlock[],
  batchWindow: BatchWindow,
): PlanBlock[] => {
  if (!blocks.length) return blocks;

  const chunkDays = Math.max(
    1,
    Math.ceil(batchWindow.totalDays / Math.max(1, blocks.length)),
  );
  const windows: Array<{ start: Date; end: Date }> = [];
  let cursor = startOfDay(batchWindow.start);
  const batchEnd = startOfDay(batchWindow.end);

  while (cursor.getTime() <= batchEnd.getTime()) {
    const endCandidate = addDays(cursor, chunkDays - 1);
    const end =
      endCandidate.getTime() > batchEnd.getTime() ? batchEnd : endCandidate;
    windows.push({ start: cursor, end });
    cursor = addDays(end, 1);
  }

  if (!windows.length) {
    windows.push({ start: batchWindow.start, end: batchWindow.end });
  }

  return blocks.map((block, index) => {
    const window = windows[Math.min(index, windows.length - 1)];
    return {
      ...block,
      timeframe: `${formatDdMmYyyy(window.start)} - ${formatDdMmYyyy(window.end)}`,
    };
  });
};

const parseAiJson = <T>(text: string): T | null => {
  try {
    const jsonPayload = extractJsonPayload(text);
    if (!jsonPayload) {
      logAi("parse:no-json-payload", {
        textLength: text.length,
        text: fullOrPreview(text, 240),
      });
      return null;
    }
    const parsed = JSON.parse(sanitizeJsonText(jsonPayload));
    if (typeof parsed !== "object" || parsed === null) return null;
    logAi("parse:success", {
      payloadLength: jsonPayload.length,
      rootType: Array.isArray(parsed) ? "array" : "object",
    });
    return parsed as T;
  } catch (err) {
    logAi("parse:error", {
      message: err instanceof Error ? err.message : String(err),
      textLength: text.length,
      text: fullOrPreview(text, 240),
    });
    console.error("AI JSON parse error", err);
    return null;
  }
};

const parseGeminiText = (data: any): string | null => {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts
    .map((part: any) => (typeof part?.text === "string" ? part.text : ""))
    .join("\n")
    .trim();
  return text || null;
};

const generateWithGemini = async (
  prompt: string,
  config: GeminiConfig = {},
): Promise<string> => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemma-3-27b-it";
  const supportsJsonMode = !model.toLowerCase().includes("gemma");
  const fetchFn = (globalThis as any).fetch as
    | ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>)
    | undefined;

  if (!apiKey || !fetchFn) {
    throw new Error("Gemini API key missing or fetch unavailable");
  }

  logAi("request:start", {
    model,
    supportsJsonMode,
    promptLength: prompt.length,
    prompt: fullOrPreview(prompt, 300),
    temperature: config.temperature ?? 0.25,
    maxOutputTokens: config.maxOutputTokens ?? 1600,
  });

  const generationConfig: Record<string, unknown> = {
    temperature: config.temperature ?? 0.25,
    maxOutputTokens: config.maxOutputTokens ?? 1600,
  };
  if (supportsJsonMode) {
    generationConfig.responseMimeType = "application/json";
  }

  const res = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=` +
      encodeURIComponent(apiKey),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig,
      }),
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    logAi("request:error", {
      model,
      status: res.status,
      bodyLength: errText.length,
      body: fullOrPreview(errText, 320),
    });
    throw new Error(`Gemini request failed: ${res.status} ${errText}`);
  }

  const data = (await res.json()) as any;
  const text = parseGeminiText(data);
  if (!text) {
    logAi("response:empty", { model });
    throw new Error("Gemini returned empty response text");
  }
  logAi("request:success", {
    model,
    responseLength: text.length,
    response: fullOrPreview(text, 220),
  });
  return text;
};

const repairJsonWithAi = async (
  rawOutput: string,
  expectedRootKey: string,
): Promise<string> => {
  logAi("repair:start", {
    expectedRootKey,
    rawLength: rawOutput.length,
    rawOutput: fullOrPreview(rawOutput, 220),
  });
  const prompt = `Fix malformed JSON. Return ONLY valid JSON and keep original meaning.
Expected root key: ${expectedRootKey}
Malformed JSON:
${rawOutput}`;
  const repaired = await generateWithGemini(prompt, {
    temperature: 0,
    maxOutputTokens: 1800,
  });
  logAi("repair:done", { repairedLength: repaired.length });
  return repaired;
};

const parseWithRepair = async <T>(
  rawText: string,
  expectedRootKey: string,
): Promise<T | null> => {
  const direct = parseAiJson<T>(rawText);
  if (direct) return direct;
  logAi("parse:needs-repair", { expectedRootKey });

  try {
    const repaired = await repairJsonWithAi(rawText, expectedRootKey);
    const repairedParsed = parseAiJson<T>(repaired);
    if (!repairedParsed) {
      logAi("parse:repair-failed", { expectedRootKey });
    }
    return repairedParsed;
  } catch (err) {
    logAi("repair:error", {
      expectedRootKey,
      message: err instanceof Error ? err.message : String(err),
    });
    console.error("AI JSON repair failed", err);
    return null;
  }
};

const slugifyKey = (value: string, fallback: string): string => {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
};

const normalizeIntakeQuestions = (input: unknown): IntakeQuestion[] => {
  if (!Array.isArray(input)) return [];
  return input
    .map((item, index) => {
      const key = slugifyKey(
        String((item as any)?.key || ""),
        `extra-${index + 1}`,
      );
      const label = String((item as any)?.label || "").trim();
      const placeholder = String((item as any)?.placeholder || "").trim();
      const optionsRaw = Array.isArray((item as any)?.options)
        ? (item as any).options
        : [];
      const options = optionsRaw
        .map((opt: unknown) => String(opt || "").trim())
        .filter(Boolean)
        .slice(0, 6);

      if (!label || options.length < 2) return null;

      return {
        key,
        label,
        placeholder,
        multiline: Boolean((item as any)?.multiline),
        required: (item as any)?.required !== false,
        options,
      } as IntakeQuestion;
    })
    .filter((q): q is IntakeQuestion => Boolean(q));
};

const signatureForQuestions = (questions: IntakeQuestion[]): string =>
  questions.map((q) => `${q.key}:${q.label}`).join("|");

const dedupeQuestionsByKey = (
  questions: IntakeQuestion[],
): IntakeQuestion[] => {
  const seen = new Set<string>();
  const unique: IntakeQuestion[] = [];
  questions.forEach((question) => {
    if (seen.has(question.key)) return;
    seen.add(question.key);
    unique.push(question);
  });
  return unique;
};

const tokenize = (value: string): string[] =>
  (value.toLowerCase().match(/[a-z0-9]+/g) || []).filter(
    (token) => token.length > 2,
  );

const toTokenSet = (value: string): Set<string> => new Set(tokenize(value));

const questionText = (question: IntakeQuestion): string =>
  `${question.label} ${question.options.join(" ")}`;

const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  a.forEach((token) => {
    if (b.has(token)) intersection += 1;
  });
  const union = a.size + b.size - intersection;
  return union ? intersection / union : 0;
};

const filterDiverseIntakeQuestions = (
  questions: IntakeQuestion[],
  baseQuestions: IntakeQuestion[],
): IntakeQuestion[] => {
  const baseTokenSets = baseQuestions.map((question) =>
    toTokenSet(questionText(question)),
  );
  const recentTokenSets = recentIntakeQuestionTexts
    .map((text) => toTokenSet(text))
    .filter((set) => set.size > 0);
  const selected: IntakeQuestion[] = [];
  const selectedTokenSets: Set<string>[] = [];
  const overlapThreshold = 0.45;

  questions.forEach((question) => {
    const tokens = toTokenSet(questionText(question));
    if (tokens.size < 3) return;

    const hasTooMuchOverlap = [
      ...baseTokenSets,
      ...recentTokenSets,
      ...selectedTokenSets,
    ].some((existing) => jaccard(tokens, existing) >= overlapThreshold);
    if (hasTooMuchOverlap) return;

    selected.push(question);
    selectedTokenSets.push(tokens);
  });

  return selected;
};

const shuffled = <T>(items: T[]): T[] => {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
};

const normalizePlanBlocks = (input: unknown): PlanBlock[] => {
  if (!Array.isArray(input)) return [];
  return input
    .map((item) => {
      const title = String((item as any)?.title || "").trim();
      const timeframe = String((item as any)?.timeframe || "").trim();
      const focus = String((item as any)?.focus || "").trim();
      const actions = (
        Array.isArray((item as any)?.actions) ? (item as any).actions : []
      )
        .map((a: unknown) => String(a || "").trim())
        .filter(Boolean)
        .slice(0, 6);
      if (!title || !timeframe || !focus || !actions.length) return null;
      return { title, timeframe, focus, actions } as PlanBlock;
    })
    .filter((b): b is PlanBlock => Boolean(b));
};

const normalizeFeedbackQuestions = (input: unknown): FeedbackQuestion[] => {
  if (!Array.isArray(input)) return [];
  const result: FeedbackQuestion[] = [];
  input.forEach((item, index) => {
    const id = slugifyKey(
      String((item as any)?.id || ""),
      `feedback-${index + 1}`,
    );
    const prompt = String((item as any)?.prompt || "").trim();
    const options = (
      Array.isArray((item as any)?.options) ? (item as any).options : []
    )
      .map((o: unknown) => String(o || "").trim())
      .filter(Boolean)
      .slice(0, 6);
    if (!prompt || options.length < 2) return;
    result.push({
      id,
      prompt,
      required: (item as any)?.required !== false,
      options,
    });
  });
  return result;
};

const FINAL_BATCH_FEEDBACK_QUESTION: FeedbackQuestion = {
  id: "final-quit-status",
  prompt: "Did you finally quit smoking?",
  required: true,
  options: ["Yes, I quit", "Not yet"],
};

const withFinalBatchQuestion = (
  questions: FeedbackQuestion[],
  isFinalBatch: boolean,
): FeedbackQuestion[] => {
  if (!isFinalBatch) return questions;
  const withoutDuplicate = questions.filter(
    (question) => question.id !== FINAL_BATCH_FEEDBACK_QUESTION.id,
  );
  return [...withoutDuplicate, FINAL_BATCH_FEEDBACK_QUESTION];
};

const BREAKER_COLOR_POOL = [
  "#1E3A5F",
  "#245D53",
  "#5A3A70",
  "#4F4A1F",
  "#6A2F45",
  "#1F4F6A",
  "#3E2F5F",
  "#2E5A3D",
];

const shuffleColors = (colors: string[]): string[] => {
  const next = [...colors];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
};

const applyBreakerColors = (breakers: CravingBreaker[]): CravingBreaker[] => {
  if (!breakers.length) return [];
  const shuffled = shuffleColors(BREAKER_COLOR_POOL);
  return breakers.map((breaker, index) => ({
    ...breaker,
    color: shuffled[index % shuffled.length],
  }));
};

const normalizeCravingBreakers = (input: unknown): CravingBreaker[] => {
  if (!Array.isArray(input)) return [];
  const result: CravingBreaker[] = [];
  input.forEach((item) => {
    const label = String((item as any)?.label || "").trim();
    const detail = String((item as any)?.detail || "").trim();
    if (!label || !detail) return;
    result.push({ label, detail });
  });
  return applyBreakerColors(result);
};

const getAiIntakeExtras = async (
  baseQuestions: IntakeQuestion[],
): Promise<IntakeQuestion[]> => {
  const baseKeys = baseQuestions.map((q) => q.key);
  const avoidedKeys = recentIntakeExtraKeys.slice(0, 10);
  const avoidedTexts = recentIntakeQuestionTexts.slice(0, 6);
  const diversityThemes = [
    "social triggers",
    "routine habits",
    "stress & emotion",
    "environment & cues",
    "support & accountability",
    "past quit attempts",
    "replacement behaviors",
    "reward design",
  ];

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const nonce = Math.random().toString(36).slice(2, 8);
    const themePack = shuffled(diversityThemes).slice(0, 4);
    const prompt = `Generate extra smoking-cessation intake questions in JSON.

Return ONLY JSON object:
{
  "extraQuestions": [
    {
      "key": "string-kebab",
      "label": "Question label",
      "placeholder": "Short placeholder",
      "multiline": false,
      "required": true,
      "options": ["Option A", "Option B", "Option C"]
    }
  ]
}

Rules:
- Generate 2 to 4 questions.
- Do NOT repeat these base keys: ${baseKeys.join(", ")}.
- Prefer not to reuse these recent extra keys: ${avoidedKeys.join(", ") || "none"}.
- Avoid semantic repeats of these recent question styles: ${avoidedTexts.join(" | ") || "none"}.
- Questions should be actionable for building a quit-smoking plan.
- Keep each options array between 3 and 6 choices.
- Prioritize variety across runs.
- Cover at least 3 distinct themes from this focus set: ${themePack.join(", ")}.
- Avoid demographic questions (gender, age, cigarettes/day, quit date).
- Avoid near-duplicate wording across generated questions.
- Use this run id to diversify output: ${nonce}
- Optional focus themes: ${diversityThemes.join(", ")}.
`;

    const rawText = await generateWithGemini(prompt, {
      temperature: 0.65,
      maxOutputTokens: 1600,
    });
    const parsed = await parseWithRepair<AiIntakeExtrasShape>(
      rawText,
      "extraQuestions",
    );

    const normalized = filterDiverseIntakeQuestions(
      dedupeQuestionsByKey(
        normalizeIntakeQuestions(parsed?.extraQuestions).filter(
          (question) => !baseKeys.includes(question.key),
        ),
      ),
      baseQuestions,
    ).slice(0, 4);

    const fallbackNormalized = dedupeQuestionsByKey(
      normalizeIntakeQuestions(parsed?.extraQuestions).filter(
        (question) => !baseKeys.includes(question.key),
      ),
    ).slice(0, 4);

    const signature = signatureForQuestions(normalized);
    const isRepeat = Boolean(
      signature && signature === lastIntakeExtrasSignature,
    );

    logAi("intake:attempt", {
      attempt,
      nonce,
      themePack,
      normalizedCount: normalized.length,
      fallbackCount: fallbackNormalized.length,
      isRepeat,
      keys: normalized.map((q) => q.key),
    });

    const result = normalized.length >= 2 ? normalized : fallbackNormalized;

    if (!result.length) continue;
    if (attempt < 3 && isRepeat) continue;

    lastIntakeExtrasSignature = signatureForQuestions(result);
    recentIntakeExtraKeys = dedupeQuestionsByKey(result)
      .map((q) => q.key)
      .concat(recentIntakeExtraKeys)
      .slice(0, 20);
    recentIntakeQuestionTexts = result
      .map((q) => questionText(q))
      .concat(recentIntakeQuestionTexts)
      .slice(0, 20);
    return result;
  }

  throw new Error("AI intake extras are missing or invalid");
};

const generatePlanWithAi = async (
  profile: Profile,
  stageInfo: StageInfo,
  batchWindow: BatchWindow,
  intakeQuestions?: IntakeQuestion[],
  answers?: Record<string, string>,
): Promise<AiPlanShape> => {
  const durationUpperBoundDays = getDynamicDurationUpperBound(
    stageInfo,
    batchWindow,
  );
  const prompt = `You are a quit-smoking coach. Return ONLY valid JSON for the plan package:
{
  "summary": string,
  "batchDurationDays": number,
  "plan": [ { "title": string, "timeframe": string, "focus": string, "actions": string[] } ],
  "feedbackQuestions": [ { "id": string, "prompt": string, "required": boolean, "options": string[] } ],
  "cravingBreakers": [ { "label": string, "detail": string } ],
  "stage": "early" | "mid" | "late"
}
Rules:
- Plan blocks: 3 to 6
- Actions per block: 3 to 6
- Feedback questions: 3 to 5
- Craving breakers: 2 to 4
- Keep concise and personalized.
- This response is ONLY for the current batch window, not the entire quit journey.
- Set batchDurationDays to an integer from 1..${durationUpperBoundDays}.
- batchDurationDays must not exceed durationUpperBoundDays.
- Use batchDurationDays as the duration for this batch.
- Every timeframe must use strict format: dd/mm/yyyy - dd/mm/yyyy
- No words like Today/Tomorrow/This week in timeframe.
- Each timeframe must stay inside the date window from batchStart to batchMaxEnd.
- If this is final batch, actions should prepare for quit-date readiness and maintenance.

Backend stage (authoritative):
stage=${stageInfo.stage}
elapsedDays=${stageInfo.elapsedDays}
remainingDays=${stageInfo.remainingDays}
totalJourneyDays=${stageInfo.totalDays}
Use this stage context when crafting plan actions.

Batch window (authoritative):
batchStart=${formatIsoDate(batchWindow.start)}
batchMaxEnd=${formatIsoDate(batchWindow.end)}
batchMaxDays=${batchWindow.totalDays}
durationUpperBoundDays=${durationUpperBoundDays}
batchIsFinal=${batchWindow.isFinalBatch}
All timeframe references must stay within this date range.

User profile:
name=${profile.name || "You"}
gender=${profile.gender || ""}
age=${profile.age || ""}
cigarettesPerDay=${profile.cigarettesPerDay}
quitDate=${profile.quitDate || ""}
triggers=${profile.triggers.join(", ")}
motivation=${profile.motivation || ""}
intakeQuestions=${JSON.stringify(intakeQuestions || [])}
answers=${JSON.stringify(answers || {})}
`;
  const rawText = await generateWithGemini(prompt, {
    temperature: 0.72,
    maxOutputTokens: 1800,
  });
  const parsed = await parseWithRepair<AiPlanShape>(rawText, "summary");

  const normalizedPlan = normalizePlanBlocks(parsed?.plan);
  const normalizedFeedback = normalizeFeedbackQuestions(
    parsed?.feedbackQuestions,
  );
  const normalizedBreakers = normalizeCravingBreakers(parsed?.cravingBreakers);
  const summary = String(parsed?.summary || "").trim();

  if (!summary || !normalizedPlan.length) {
    throw new Error("AI plan output invalid: missing summary or plan blocks");
  }

  return {
    summary,
    plan: normalizedPlan,
    feedbackQuestions: normalizedFeedback,
    cravingBreakers: normalizedBreakers,
    cadence: parsed?.cadence,
    stage: parsed?.stage,
  };
};

const generatePlanInternal = async (
  userId: string,
  profile: Profile,
  stageInfo: StageInfo,
  batchWindow: BatchWindow,
  journeyStartAt: string,
  intakeQuestions?: IntakeQuestion[],
  answers?: Record<string, string>,
): Promise<PlanResponse> => {
  const aiPlan = await generatePlanWithAi(
    profile,
    stageInfo,
    batchWindow,
    intakeQuestions,
    answers,
  );
  const durationUpperBoundDays = getDynamicDurationUpperBound(
    stageInfo,
    batchWindow,
  );
  const batchDurationDays = normalizeBatchDurationDays(
    aiPlan.batchDurationDays,
    durationUpperBoundDays,
  );
  const resolvedBatchEnd = addDays(batchWindow.start, batchDurationDays - 1);
  const cappedBatchEnd =
    resolvedBatchEnd.getTime() > batchWindow.end.getTime()
      ? batchWindow.end
      : resolvedBatchEnd;
  const resolvedBatchWindow: BatchWindow = {
    start: batchWindow.start,
    end: cappedBatchEnd,
    totalDays: Math.max(1, diffDays(batchWindow.start, cappedBatchEnd) + 1),
    isFinalBatch:
      batchWindow.isFinalBatch &&
      cappedBatchEnd.getTime() >= batchWindow.end.getTime(),
  };
  const normalizedCadence = normalizeCadenceForBatch(
    aiPlan.cadence,
    resolvedBatchWindow.totalDays,
  );
  const strictTimeframedPlan = applyStrictDateTimeframes(
    aiPlan.plan || [],
    resolvedBatchWindow,
  );
  logCadenceTimeframeFit(
    normalizedCadence,
    strictTimeframedPlan,
    resolvedBatchWindow.totalDays,
  );
  const timestamp = nowIso();
  const feedbackQuestions = withFinalBatchQuestion(
    aiPlan.feedbackQuestions || [],
    resolvedBatchWindow.isFinalBatch,
  );
  const actionStatus = buildInitialActionStatus(strictTimeframedPlan);
  return {
    id: doc(getPlansCollection(userId)).id,
    userId,
    summary: aiPlan.summary,
    plan: strictTimeframedPlan,
    feedbackQuestions,
    cravingBreakers: aiPlan.cravingBreakers || [],
    actionStatus,
    batchDurationDays: resolvedBatchWindow.totalDays,
    isFinalBatch: resolvedBatchWindow.isFinalBatch,
    cadence: normalizedCadence,
    stage: stageInfo.stage,
    batchDeadline: resolvedBatchWindow.end.toISOString(),
    intakeQuestions,
    profile,
    status: "active",
    createdAt: journeyStartAt,
    updatedAt: timestamp,
  };
};

export const planService: PlanService = {
  getIntakeQuestions: async () => {
    const base = intakeQuestionService.getBaseQuestions();
    const extras = await getAiIntakeExtras(base);
    return [...base, ...extras];
  },

  getExistingPlan: async (userId: string) => {
    if (currentPlan && currentPlan.userId === userId) return currentPlan;
    const latest = await fetchLatestPlan(userId);
    return latest;
  },

  generatePlan: async (
    userId: string,
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
    answers?: Record<string, string>,
  ) => {
    // Mark previous plan as closed if exists
    const prev = await fetchLatestPlan(userId);
    if (prev && prev.status !== "closed") {
      await planService.setStatus({ userId, id: prev.id, status: "closed" });
    }
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const journeyStartAt = nowIso();
    const stageInfo = computeStageInfo({
      journeyStartAt,
      quitDate: normalized.quitDate,
      forceEarly: true,
    });
    const batchWindow = computeBatchWindow({
      quitDate: normalized.quitDate,
    });
    const questionSet = intakeQuestions?.length
      ? intakeQuestions
      : await planService.getIntakeQuestions();
    const plan = await generatePlanInternal(
      userId,
      normalized,
      stageInfo,
      batchWindow,
      journeyStartAt,
      questionSet,
      answers,
    );
    return persistPlanBestEffort(plan);
  },

  generateNextFromFeedback: async (
    userId: string,
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
    answers?: Record<string, string>,
  ) => {
    // Mark previous plan as closed if exists and not final batch
    const prev = await fetchLatestPlan(userId);
    if (prev && prev.status !== "closed" && !prev.isFinalBatch) {
      await planService.setStatus({ userId, id: prev.id, status: "closed" });
    }
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const journeyStartAt = currentPlan?.createdAt || nowIso();
    const stageInfo = computeStageInfo({
      journeyStartAt,
      quitDate: normalized.quitDate,
      forceEarly: false,
    });
    const batchWindow = computeBatchWindow({
      quitDate: normalized.quitDate,
      previousBatchDeadline: currentPlan?.batchDeadline,
    });
    const questionSet = intakeQuestions?.length
      ? intakeQuestions
      : await planService.getIntakeQuestions();
    const plan = await generatePlanInternal(
      userId,
      normalized,
      stageInfo,
      batchWindow,
      journeyStartAt,
      questionSet,
      answers,
    );
    return persistPlanBestEffort(plan);
  },

  setStatus: async ({
    userId,
    id,
    status,
  }: {
    userId: string;
    id: string;
    status: "inactive" | "active" | "expired";
  }) => {
    const userPlansCollection = getPlansCollection(userId);
    const docRef = doc(userPlansCollection, id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const data = snap.data() as PlanResponse;
    const updated = { ...data, status, updatedAt: nowIso() };
    await updateDoc(docRef, {
      status: updated.status,
      updatedAt: updated.updatedAt,
    });
    currentPlan = updated;
    return updated;
  },

  updateProgress: async ({
    userId,
    id,
    actionId,
    status,
    statuses,
  }: {
    userId: string;
    id: string;
    actionId?: string;
    status?: ActionStatus;
    statuses?: Record<string, ActionStatus>;
  }) => {
    const userPlansCollection = getPlansCollection(userId);
    const docRef = doc(userPlansCollection, id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;

    const data = snap.data() as PlanResponse;
    const existing = sanitizeStatuses(
      (data.actionStatus || {}) as Record<string, unknown>,
    );
    const incoming = sanitizeStatuses(statuses as Record<string, unknown>);
    const merged: Record<string, ActionStatus> = {
      ...existing,
      ...incoming,
    };

    if (actionId && isValidActionStatus(status)) {
      merged[actionId] = status;
    }

    const updatedAt = nowIso();
    const updated: PlanResponse = {
      ...data,
      actionStatus: merged,
      lastActionId: actionId,
      updatedAt,
    };

    await updateDoc(docRef, {
      actionStatus: merged,
      lastActionId: actionId || null,
      updatedAt,
    });

    currentPlan = updated;
    return updated;
  },

  deletePlan: async (userId: string, id: string) => {
    // Instead of deleting, mark as closed
    const userPlansCollection = getPlansCollection(userId);
    const docRef = doc(userPlansCollection, id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return false;
    const data = snap.data() as PlanResponse;
    if (data.status === "closed") return true;
    await updateDoc(docRef, {
      status: "closed",
      updatedAt: nowIso(),
    });
    if (currentPlan?.id === id) currentPlan = null;
    return true;
  },
};

export { intakeQuestionService } from "./plan-engine";
export * from "./plan-types";
