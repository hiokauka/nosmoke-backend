import { Router } from "express";
import { v4 as uuid } from "uuid";

export type PlanBlock = {
  title: string;
  timeframe: string;
  focus: string;
  actions: string[];
};

export type PlanResponse = {
  id: string;
  summary: string;
  plan: PlanBlock[];
  savings?: number;
  cadence?: Cadence;
  stage?: "early" | "mid" | "late";
  feedbackQuestions?: { id: string; prompt: string; required?: boolean }[];
  intakeQuestions?: {
    key: string;
    label: string;
    placeholder?: string;
    multiline?: boolean;
    required?: boolean;
  }[];
  cravingBreakers?: { label: string; detail: string; color?: string }[];
  profile?: Profile;
};

type Profile = {
  name: string;
  cigarettesPerDay: number;
  quitDate?: string;
  triggers: string[];
  motivation?: string;
};

type Cadence = {
  type: "daily" | "3-day" | "weekly" | "custom";
  days?: number;
  rationale?: string;
};

const router = Router();

const feedbackQuestions = [
  { id: "craving-shift", prompt: "How did cravings change today?" },
  { id: "hardest-moment", prompt: "What was the hardest moment?" },
  {
    id: "replacement",
    prompt: "Which replacement or coping tactic worked best?",
  },
  { id: "mood-energy", prompt: "Mood or sleep changes?" },
  { id: "freeform", prompt: "Anything else we should tweak?" },
];

const cravingBreakers = [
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
];

const stageFromDays = (daysRemaining: number): "early" | "mid" | "late" => {
  if (Number.isNaN(daysRemaining)) return "mid";
  if (daysRemaining > 14) return "early";
  if (daysRemaining >= 7) return "mid";
  return "late";
};

const cadenceFromInputs = (
  cigarettesPerDay: number,
  daysRemaining: number,
): Cadence => {
  if (Number.isNaN(daysRemaining) || daysRemaining <= 0) {
    return { type: "daily", rationale: "Quit date near; daily check-ins." };
  }
  if (cigarettesPerDay > 15) {
    return {
      type: "3-day",
      days: 3,
      rationale: "Heavier use; 3-day rhythm to taper.",
    };
  }
  if (daysRemaining <= 7) {
    return { type: "daily", rationale: "Tight window; daily actions." };
  }
  return {
    type: "weekly",
    days: 7,
    rationale: "Balanced pace for moderate use.",
  };
};

const buildPlan = (
  name: string,
  triggers: string,
  cadence: Cadence,
  daysRemaining: number,
): PlanBlock[] => {
  const safeName = name || "You";
  const triggerLabel = triggers || "your usual triggers";
  const cadenceLabel =
    cadence.type === "3-day" ? "every 3 days" : cadence.type || "weekly";
  return [
    {
      title: "Prime your space",
      timeframe: "Today",
      focus: "Remove friction and set the tone for quitting.",
      actions: [
        "Clear ashtrays, lighters, and spare packs from sight.",
        "Set a 3-minute box-breathing timer on your phone.",
        `Write a sticky note with your why and place it near ${triggerLabel}.`,
      ],
    },
    {
      title: "Stabilize cravings",
      timeframe: cadence.type === "daily" ? "Tomorrow" : "Next few days",
      focus: "Swap cigarettes with quick replacements and track urges.",
      actions: [
        "Swap two cigarettes with gum or herbal tea.",
        `Text a friend after your toughest trigger: ${triggerLabel}.`,
        "Log each craving with a 1-10 score to spot patterns.",
      ],
    },
    {
      title: "Lock in the habit",
      timeframe: daysRemaining > 7 ? "This week" : "Before quit day",
      focus: "Layer positive cues and small wins to stay on track.",
      actions: [
        "Start mornings with an 8-minute brisk walk.",
        `Plan a small reward if you stay on pace ${cadenceLabel}.`,
        "Journal one line each night: craving level and what helped most.",
      ],
    },
  ];
};

// Mock existing plan + profile for clients that want to load a saved plan before generating.
router.get("/get-plan", (req, res) => {
  const profile: Profile = {
    name: "Jamie",
    cigarettesPerDay: 8,
    quitDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10),
    triggers: ["stress", "coffee"],
    motivation: "Feel better and save cash",
  };

  const today = new Date();
  const parsedQuitDate = profile.quitDate ? new Date(profile.quitDate) : null;
  const msRemaining = parsedQuitDate
    ? parsedQuitDate.getTime() - today.getTime()
    : NaN;
  const daysRemaining = Math.max(
    0,
    Math.round(msRemaining / (1000 * 60 * 60 * 24)),
  );
  const stage = stageFromDays(daysRemaining);
  const cadence = cadenceFromInputs(profile.cigarettesPerDay, daysRemaining);

  const response: PlanResponse = {
    id: uuid(),
    summary: `${profile.name} has a saved batch. Stage: ${stage}. Cadence: ${cadence.type}.`,
    plan: buildPlan(
      profile.name,
      profile.triggers.join(", "),
      cadence,
      daysRemaining,
    ),
    savings: profile.cigarettesPerDay * 7 * 0.8,
    cadence,
    stage,
    feedbackQuestions,
    cravingBreakers,
    profile,
  };

  res.json(response);
});

router.post("/generate", (req, res) => {
  const {
    name = "",
    cigarettesPerDay = 0,
    quitDate,
    triggers = [],
    motivation = "",
    extraQuestions = [],
  } = req.body || {};

  const parsedQuitDate = quitDate ? new Date(quitDate) : null;
  const today = new Date();
  const msRemaining = parsedQuitDate
    ? parsedQuitDate.getTime() - today.getTime()
    : NaN;
  const daysRemaining = Math.max(
    0,
    Math.round(msRemaining / (1000 * 60 * 60 * 24)),
  );
  const stage = stageFromDays(daysRemaining);
  const cadence = cadenceFromInputs(
    Number(cigarettesPerDay) || 0,
    daysRemaining,
  );

  const response: PlanResponse = {
    id: uuid(),
    summary: `${name || "You"} are getting a tailored batch. Stage: ${stage}. Cadence: ${cadence.type}.`,
    plan: buildPlan(
      name,
      (triggers as string[]).join(", "),
      cadence,
      daysRemaining,
    ),
    savings: Number(cigarettesPerDay) * 7 * 0.8 || undefined,
    cadence,
    stage,
    feedbackQuestions,
    intakeQuestions: extraQuestions,
    cravingBreakers,
  };

  res.json(response);
});

router.patch("/:id/progress", (req, res) => {
  console.log("progress update", { id: req.params.id, body: req.body });
  res.json({ ok: true });
});

router.post("/:id/feedback", (req, res) => {
  console.log("feedback", { id: req.params.id, body: req.body });
  const { quitDate } = req.body || {};
  const parsedQuitDate = quitDate ? new Date(quitDate) : null;
  const today = new Date();
  const msRemaining = parsedQuitDate
    ? parsedQuitDate.getTime() - today.getTime()
    : NaN;
  const daysRemaining = Math.max(
    0,
    Math.round(msRemaining / (1000 * 60 * 60 * 24)),
  );
  const stage = stageFromDays(daysRemaining);
  const cadence = cadenceFromInputs(0, daysRemaining);

  const next: PlanResponse = {
    id: uuid(),
    summary: "Updated batch based on your feedback.",
    plan: buildPlan("You", "your triggers", cadence, daysRemaining),
    cadence,
    stage,
    feedbackQuestions,
    cravingBreakers,
  };

  res.json({ ok: true, next });
});

export const planRoutes = router;
