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

const ensureDefaultPlan = (): PlanResponse => {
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
  return currentPlan as PlanResponse;
};

const persist = (plan: PlanResponse) => {
  currentPlan = plan;
  return plan;
};

export const mockPlanService: PlanService = {
  getIntakeQuestions: async () => defaultIntakeQuestions(),

  getExistingPlan: async () => ensureDefaultPlan(),

  generatePlan: async (
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
    _answers?: Record<string, string>,
  ) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const plan = buildPlanResponse(
      normalized,
      intakeQuestions ?? defaultIntakeQuestions(),
    );
    return persist(plan);
  },

  generateNextFromFeedback: async ({ profile, intakeQuestions }) => {
    const normalized = normalizeProfileInput(profile, currentPlan?.profile);
    const plan = buildPlanResponse(
      normalized,
      intakeQuestions ?? defaultIntakeQuestions(),
    );
    return persist(plan);
  },

  setStatus: async ({ id, status }) => {
    if (!currentPlan || currentPlan.id !== id) return null;
    currentPlan = { ...currentPlan, status };
    return currentPlan;
  },
};
