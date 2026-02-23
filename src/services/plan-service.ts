import {
  collection,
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
  Cadence,
  CravingBreaker,
  FeedbackQuestion,
  IntakeQuestion,
  PlanBlock,
  PlanResponse,
  PlanService,
  Profile,
} from "./plan-types";

const plansCollection = collection(db, "plans");
let currentPlan: PlanResponse | null = null;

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

const hydratePlan = (data: PlanResponse): PlanResponse => {
  return {
    ...data,
    intakeQuestions:
      data.intakeQuestions ?? intakeQuestionService.getBaseQuestions(),
  };
};

const fetchLatestPlan = async (): Promise<PlanResponse | null> => {
  const q = query(plansCollection, orderBy("createdAt", "desc"), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const data = snap.docs[0].data() as PlanResponse;
  currentPlan = hydratePlan(data);
  return currentPlan;
};

const persistPlan = async (plan: PlanResponse): Promise<PlanResponse> => {
  const docRef = doc(plansCollection, plan.id);
  const timestamp = nowIso();
  const payload: PlanResponse = {
    ...plan,
    createdAt: plan.createdAt || timestamp,
    updatedAt: timestamp,
  };
  await setDoc(docRef, payload);
  currentPlan = payload;
  return payload;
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

const normalizeCravingBreakers = (input: unknown): CravingBreaker[] => {
  if (!Array.isArray(input)) return [];
  const result: CravingBreaker[] = [];
  input.forEach((item) => {
    const label = String((item as any)?.label || "").trim();
    const detail = String((item as any)?.detail || "").trim();
    const color = String((item as any)?.color || "").trim();
    if (!label || !detail) return;
    const next: CravingBreaker = color
      ? { label, detail, color }
      : { label, detail };
    result.push(next);
  });
  return result;
};

const getAiIntakeExtras = async (
  baseQuestions: IntakeQuestion[],
): Promise<IntakeQuestion[]> => {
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
- Generate exactly 3 extra questions.
- Do NOT repeat these base keys: ${baseQuestions.map((q) => q.key).join(", ")}.
- Questions should be actionable for building a quit-smoking plan.
- Keep each options array between 3 and 6 choices.
`;

  const rawText = await generateWithGemini(prompt);
  const parsed = await parseWithRepair<AiIntakeExtrasShape>(
    rawText,
    "extraQuestions",
  );
  const normalized = normalizeIntakeQuestions(parsed?.extraQuestions);
  if (!normalized.length) {
    throw new Error("AI intake extras are missing or invalid");
  }

  return normalized.slice(0, 4);
};

const generatePlanWithAi = async (
  profile: Profile,
  stageInfo: StageInfo,
  intakeQuestions?: IntakeQuestion[],
  answers?: Record<string, string>,
): Promise<AiPlanShape> => {
  const prompt = `You are a quit-smoking coach. Return ONLY valid JSON for the plan package:
{
  "summary": string,
  "plan": [ { "title": string, "timeframe": string, "focus": string, "actions": string[] } ],
  "feedbackQuestions": [ { "id": string, "prompt": string, "required": boolean, "options": string[] } ],
  "cravingBreakers": [ { "label": string, "detail": string, "color": string } ],
  "cadence": { "type": "daily" | "2-day" | "3-day" | "weekly", "days"?: number, "rationale"?: string },
  "stage": "early" | "mid" | "late"
}
Rules:
- Plan blocks: 3 to 6
- Actions per block: 3 to 6
- Feedback questions: 3 to 5
- Craving breakers: 2 to 4
- Keep concise and personalized.

Backend stage (authoritative):
stage=${stageInfo.stage}
elapsedDays=${stageInfo.elapsedDays}
remainingDays=${stageInfo.remainingDays}
totalJourneyDays=${stageInfo.totalDays}
Use this stage context when crafting plan actions.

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
  const rawText = await generateWithGemini(prompt);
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
  profile: Profile,
  stageInfo: StageInfo,
  journeyStartAt: string,
  intakeQuestions?: IntakeQuestion[],
  answers?: Record<string, string>,
): Promise<PlanResponse> => {
  const aiPlan = await generatePlanWithAi(
    profile,
    stageInfo,
    intakeQuestions,
    answers,
  );
  const timestamp = nowIso();
  return {
    id: doc(plansCollection).id,
    summary: aiPlan.summary,
    plan: aiPlan.plan || [],
    feedbackQuestions: aiPlan.feedbackQuestions || [],
    cravingBreakers: aiPlan.cravingBreakers || [],
    cadence: aiPlan.cadence,
    stage: stageInfo.stage,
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

  getExistingPlan: async () => {
    if (currentPlan) return currentPlan;
    const latest = await fetchLatestPlan();
    return latest;
  },

  generatePlan: async (profile, intakeQuestions, answers) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const journeyStartAt = nowIso();
    const stageInfo = computeStageInfo({
      journeyStartAt,
      quitDate: normalized.quitDate,
      forceEarly: true,
    });
    const questionSet = intakeQuestions?.length
      ? intakeQuestions
      : await planService.getIntakeQuestions();
    const plan = await generatePlanInternal(
      normalized,
      stageInfo,
      journeyStartAt,
      questionSet,
      answers,
    );
    return persistPlan(plan);
  },

  generateNextFromFeedback: async ({ profile, intakeQuestions, answers }) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const journeyStartAt = currentPlan?.createdAt || nowIso();
    const stageInfo = computeStageInfo({
      journeyStartAt,
      quitDate: normalized.quitDate,
      forceEarly: false,
    });
    const questionSet = intakeQuestions?.length
      ? intakeQuestions
      : await planService.getIntakeQuestions();
    const plan = await generatePlanInternal(
      normalized,
      stageInfo,
      journeyStartAt,
      questionSet,
      answers,
    );
    return persistPlan(plan);
  },

  setStatus: async ({ id, status }) => {
    const docRef = doc(plansCollection, id);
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
};

export { intakeQuestionService } from "./plan-engine";
export * from "./plan-types";
