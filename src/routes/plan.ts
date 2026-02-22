import { Router } from "express";
import {
  intakeQuestionService,
  planService,
  PlanResponse,
  Profile,
} from "../services/plan-service";

const router = Router();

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

  const profile: Profile = {
    name,
    gender: gender || "",
    age: age || "",
    cigarettesPerDay: Number(cigarettesPerDay) || 0,
    quitDate,
    triggers: Array.isArray(triggers)
      ? (triggers as string[])
      : String(triggers || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
    motivation,
  };

  const response = planService.generatePlan(profile, extraQuestions);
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

  const profile: Profile = {
    name: feedbackProfile?.name || "You",
    gender: feedbackProfile?.gender || gender || "",
    age: feedbackProfile?.age || age || "",
    cigarettesPerDay: Number(feedbackProfile?.cigarettesPerDay) || 0,
    quitDate: feedbackProfile?.quitDate || quitDate,
    triggers: Array.isArray(triggers)
      ? (triggers as string[])
      : String(triggers || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
    motivation: feedbackProfile?.motivation || motivation,
  };

  const next = planService.generateNextFromFeedback({
    profile,
    intakeQuestions,
    completion,
    answers,
  });

  return res.json({ ok: true, next } as { ok: boolean; next: PlanResponse });
});

export const planRoutes = router;
