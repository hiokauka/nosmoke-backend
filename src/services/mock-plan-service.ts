import {
  buildPlanResponse,
  defaultIntakeQuestions,
  normalizeProfileInput,
} from "./plan-engine";
import {
  IntakeQuestion,
  PlanResponse,
  PlanService,
  Profile,
} from "./plan-types";

let currentPlan: PlanResponse | null = null;

const ensureDefaultPlan = (userId: string): PlanResponse => {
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
    currentPlan = buildPlanResponse(profile, defaultIntakeQuestions(), userId);
  }
  return currentPlan as PlanResponse;
};

const persist = (plan: PlanResponse) => {
  currentPlan = plan;
  return plan;
};

export const mockPlanService: PlanService = {
  getIntakeQuestions: async () => defaultIntakeQuestions(),

  getExistingPlan: async (userId: string) => ensureDefaultPlan(userId),

  generatePlan: async (
    userId: string,
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
    _answers?: Record<string, string>,
  ) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const plan = buildPlanResponse(
      normalized,
      intakeQuestions ?? defaultIntakeQuestions(),
      userId,
    );
    return persist(plan);
  },

  generateNextFromFeedback: async (
    userId: string,
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
    _answers?: Record<string, string>,
  ) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const plan = buildPlanResponse(
      normalized,
      intakeQuestions ?? defaultIntakeQuestions(),
      userId,
    );
    return persist(plan);
  },

  setStatus: async ({ userId, id, status }) => {
    if (!currentPlan || currentPlan.id !== id || currentPlan.userId !== userId)
      return null;
    currentPlan = { ...currentPlan, status };
    return currentPlan;
  },

  updateProgress: async ({ userId, id, actionId, status, statuses }) => {
    if (!currentPlan || currentPlan.id !== id || currentPlan.userId !== userId)
      return null;
    const existing = currentPlan.actionStatus || {};
    const incoming = statuses || {};
    const merged = { ...existing, ...incoming } as Record<string, any>;
    if (actionId && status) merged[actionId] = status;
    currentPlan = {
      ...currentPlan,
      actionStatus: merged,
      lastActionId: actionId,
    };
    return currentPlan;
  },

  deletePlan: async (userId: string, id: string) => {
    if (!currentPlan || currentPlan.id !== id || currentPlan.userId !== userId)
      return false;
    currentPlan = null;
    return true;
  },
};
