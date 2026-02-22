import { Router } from "express";
import {
  intakeQuestionService,
  planService,
  PlanResponse,
  Profile,
} from "../services/plan-service";

const router = Router();

const parseCigsPerDay = (val: unknown): number => {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
  const str = String(val || "").trim();
  const direct = Number(str);
  if (!Number.isNaN(direct) && direct > 0) return direct;
  if (str.includes("-")) {
    const [lo, hi] = str.split("-").map((p) => Number(p.replace(/\D/g, "")));
    if (!Number.isNaN(lo) && !Number.isNaN(hi) && hi >= lo) return hi; // use upper bound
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

const mergeProfile = (incoming: Profile, fallback?: Profile): Profile => {
  const base = fallback || ({} as Profile);
  return {
    name: incoming.name || base.name || "",
    gender: incoming.gender || base.gender || "",
    age: incoming.age || base.age || "",
    cigarettesPerDay:
      typeof incoming.cigarettesPerDay === "number" &&
      incoming.cigarettesPerDay > 0
        ? incoming.cigarettesPerDay
        : base.cigarettesPerDay || 0,
    quitDate: incoming.quitDate || base.quitDate,
    triggers: incoming.triggers?.length
      ? incoming.triggers
      : base.triggers || [],
    motivation: incoming.motivation || base.motivation || "",
  };
};

router.get("/get-plan", (_req, res) => {
  const response = planService.getExistingPlan();
  if (!response) {
    return res.status(404).json({ ok: false, error: "No saved plan" });
  }
  return res.json(response as PlanResponse);
});

router.get("/intake-questions", (_req, res) => {
  const base = intakeQuestionService.getBaseQuestions();
  const aiExtras = intakeQuestionService.getAiExtras();
  return res.json({ base, aiExtras });
});

router.post("/generate", (req, res) => {
  const {
    name = "",
    gender,
    age,
    cigarettesPerDay = 0,
    quitDate,
    triggers = [],
    motivation = "",
    extraQuestions = [],
  } = req.body || {};

  const fallbackProfile = planService.getExistingPlan()?.profile;

  const profile: Profile = {
    name,
    gender: gender || "",
    age: age || "",
    cigarettesPerDay: parseCigsPerDay(cigarettesPerDay),
    quitDate,
    triggers: Array.isArray(triggers)
      ? (triggers as string[])
      : String(triggers || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
    motivation,
  };

  const mergedProfile = mergeProfile(profile, fallbackProfile || undefined);

  const response = planService.generatePlan(mergedProfile, extraQuestions);
  return res.json(response as PlanResponse);
});

router.patch("/:id/progress", (req, res) => {
  console.log("progress update", { id: req.params.id, body: req.body });
  // TODO: Persist progress in a data store when backend is wired up.
  res.json({ ok: true });
});

router.patch("/:id/status", (req, res) => {
  const { status } = req.body || {};
  if (status !== "inactive" && status !== "active" && status !== "expired") {
    return res.status(400).json({ ok: false, error: "Invalid status" });
  }

  const updated = planService.setStatus({ id: req.params.id, status });
  if (!updated) {
    return res.status(404).json({ ok: false, error: "Plan not found" });
  }

  return res.json(updated as PlanResponse);
});

router.post("/:id/feedback", (req, res) => {
  console.log("feedback", { id: req.params.id, body: req.body });
  const {
    profile: feedbackProfile,
    gender,
    age,
    quitDate,
    triggers = [],
    motivation = "",
    completion,
    answers,
    intakeQuestions,
  } = req.body || {};

  const fallbackProfile = planService.getExistingPlan()?.profile;

  const profile: Profile = {
    name: feedbackProfile?.name || "You",
    gender: feedbackProfile?.gender || gender || "",
    age: feedbackProfile?.age || age || "",
    cigarettesPerDay: parseCigsPerDay(feedbackProfile?.cigarettesPerDay),
    quitDate: feedbackProfile?.quitDate || quitDate,
    triggers: Array.isArray(triggers)
      ? (triggers as string[])
      : String(triggers || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
    motivation: feedbackProfile?.motivation || motivation,
  };

  const mergedProfile = mergeProfile(profile, fallbackProfile || undefined);

  const next = planService.generateNextFromFeedback({
    profile: mergedProfile,
    intakeQuestions,
    completion,
    answers,
  });

  return res.json({ ok: true, next } as { ok: boolean; next: PlanResponse });
});

export const planRoutes = router;
