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
  /** From onboarding (for plan generation / AI) */
  firstCigaretteTime?: string;
  yearsSmoking?: number;
  spendPerDayRm?: number;
  whyQuit?: string;
  motivationLevel?: number;
  situationMost?: string;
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
export type ActionStatus = "todo" | "done" | "snoozed";

export type PlanResponse = {
  id: string;
  userId: string;
  summary: string;
  plan: PlanBlock[];
  savings?: number;
  batchDurationDays?: number;
  isFinalBatch?: boolean;
  batchDeadline?: string;
  status?: "inactive" | "active" | "expired" | "closed";
  cadence?: Cadence;
  stage?: "early" | "mid" | "late";
  feedbackQuestions?: FeedbackQuestion[];
  intakeQuestions?: IntakeQuestion[];
  cravingBreakers?: CravingBreaker[];
  actionStatus?: Record<string, ActionStatus>;
  lastActionId?: string;
  profile?: Profile;
  createdAt?: string;
  updatedAt?: string;
};

export type PlanService = {
  getIntakeQuestions(): Promise<IntakeQuestion[]>;
  getExistingPlan(userId: string): Promise<PlanResponse | null>;
  generatePlan(
    userId: string,
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
    answers?: Record<string, string>,
  ): Promise<PlanResponse>;
  generateNextFromFeedback(
    userId: string,
    profile: Partial<Profile>,
    intakeQuestions?: IntakeQuestion[],
    answers?: Record<string, string>,
  ): Promise<PlanResponse>;
  setStatus(params: {
    userId: string;
    id: string;
    status: "inactive" | "active" | "expired" | "closed";
  }): Promise<PlanResponse | null>;
  updateProgress(params: {
    userId: string;
    id: string;
    actionId?: string;
    status?: ActionStatus;
    statuses?: Record<string, ActionStatus>;
  }): Promise<PlanResponse | null>;
  deletePlan(userId: string, id: string): Promise<boolean>;
};

// Convenience factory for IDs when callers need a standalone UUID
export const newPlanId = () => uuid();
