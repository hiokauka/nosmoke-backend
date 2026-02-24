import { Router, Request, Response } from "express";
import { planService, PlanResponse, Profile } from "../services/plan-service";
import { optionalAuth } from "../middleware/requireAuth";

const router = Router();

/** Resolve userId from Bearer token (req.user.uid) or x-user-id header */
function getUserId(req: Request): string | null {
  const fromAuth = (req as Request & { user?: { uid: string } }).user?.uid;
  if (fromAuth) return fromAuth;
  const fromHeader = String(req.headers["x-user-id"] || "").trim();
  return fromHeader || null;
}

router.get("/get-plan", async (req, res) => {
  try {
    const userId = String(
      req.headers["x-user-id"] || req.query.userId || "",
    ).trim();
    if (!userId)
      return res.status(400).json({ ok: false, error: "Missing user id" });
    const response = await planService.getExistingPlan(userId);
    if (!response) {
      return res.status(404).json({ ok: false, error: "No saved plan" });
    }
    return res.json(response as PlanResponse);
  } catch (err) {
    console.error("/get-plan error", err);
    return res.status(500).json({ ok: false, error: "Failed to fetch plan" });
  }
});

router.get("/intake-questions", (_req, res) => {
  const handle = async () => {
    const questions = await planService.getIntakeQuestions();
    const baseCount = 4;
    return res.json({
      questions,
      base: questions.slice(0, baseCount),
      aiExtras: questions.slice(baseCount),
    });
  };

  void handle().catch((err) => {
    console.error("/intake-questions error", err);
    res
      .status(500)
      .json({ ok: false, error: "Failed to get intake questions" });
  });
});

/**
 * POST /api/plan/generate
 * Combined profile (onboarding) + intake (quitDate, extraQuestions).
 * Auth: Bearer token or x-user-id header.
 */
router.post(
  "/generate",
  optionalAuth,
  async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      if (!userId)
        return res.status(400).json({ ok: false, error: "Missing user id (send Bearer token or x-user-id header)" });

      const body = req.body || {};
      const {
        name = "",
        gender,
        age,
        cigarettesPerDay = 0,
        firstCigaretteTime,
        yearsSmoking,
        spendPerDayRm,
        whyQuit,
        motivationLevel,
        situationMost,
        quitDate,
        triggers = [],
        motivation = "",
        locale,
        timezone,
        extraQuestions = [],
      } = body;

      const profile: Partial<Profile> = {
        name: typeof name === "string" ? name : String(name ?? ""),
        gender: gender ?? "",
        age: age !== undefined && age !== null ? String(age) : "",
        cigarettesPerDay: typeof cigarettesPerDay === "number" && Number.isFinite(cigarettesPerDay)
          ? cigarettesPerDay
          : Number(cigarettesPerDay) || 0,
        quitDate: quitDate ?? undefined,
        triggers: Array.isArray(triggers) ? triggers : [],
        motivation: motivation ?? "",
        firstCigaretteTime: firstCigaretteTime ?? undefined,
        yearsSmoking: yearsSmoking ?? undefined,
        spendPerDayRm: spendPerDayRm ?? undefined,
        whyQuit: whyQuit ?? undefined,
        motivationLevel: motivationLevel ?? undefined,
        situationMost: situationMost ?? undefined,
      };

      const answers: Record<string, string> = {};
      if (Array.isArray(extraQuestions)) {
        for (const q of extraQuestions) {
          if (q && typeof q.key === "string" && q.value !== undefined) {
            answers[q.key] = String(q.value);
          }
        }
      }

      const response = await planService.generatePlan(
        userId,
        profile,
        undefined,
        Object.keys(answers).length ? answers : undefined,
      );
      return res.json(response as PlanResponse);
    } catch (err) {
      console.error("/generate error", err);
      return res
        .status(500)
        .json({ ok: false, error: "Failed to generate plan" });
    }
  }
);

const handleStatusUpdate = async (req: any, res: any) => {
  const { status } = req.body || {};
  if (!status || !["inactive", "active", "expired"].includes(status)) {
    return res.status(400).json({ ok: false, error: "Invalid status" });
  }

  try {
    const userId = String(
      req.headers["x-user-id"] || req.query.userId || req.body.userId || "",
    ).trim();
    if (!userId)
      return res.status(400).json({ ok: false, error: "Missing user id" });
    const updated = await planService.setStatus({
      userId,
      id: req.params.id,
      status,
    });
    if (!updated) {
      return res.status(404).json({ ok: false, error: "Plan not found" });
    }
    return res.json(updated as PlanResponse);
  } catch (err) {
    console.error("/status error", err);
    return res
      .status(500)
      .json({ ok: false, error: "Failed to update status" });
  }
};

router.post("/:id/status", handleStatusUpdate);
router.patch("/:id/status", handleStatusUpdate);

router.patch("/:id/progress", async (req, res) => {
  try {
    const userId = String(
      req.headers["x-user-id"] || req.query.userId || req.body.userId || "",
    ).trim();
    if (!userId)
      return res.status(400).json({ ok: false, error: "Missing user id" });
    const { actionId, status, statuses } = req.body || {};
    const updated = await planService.updateProgress({
      userId,
      id: req.params.id,
      actionId,
      status,
      statuses,
    });
    if (!updated) {
      return res.status(404).json({ ok: false, error: "Plan not found" });
    }
    return res.json(updated as PlanResponse);
  } catch (err) {
    console.error("/progress error", err);
    return res
      .status(500)
      .json({ ok: false, error: "Failed to update progress" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const userId = String(
      req.headers["x-user-id"] || req.query.userId || req.body.userId || "",
    ).trim();
    if (!userId)
      return res.status(400).json({ ok: false, error: "Missing user id" });
    const deleted = await planService.deletePlan(userId, req.params.id);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: "Plan not found" });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error("/delete error", err);
    return res.status(500).json({ ok: false, error: "Failed to delete plan" });
  }
});

router.post("/:id/feedback", async (req, res) => {
  try {
    const {
      profile: feedbackProfile,
      gender,
      age,
      quitDate,
      triggers,
      motivation = "",
      completion,
      answers,
      intakeQuestions,
      isFinalBatch,
    } = req.body || {};

    const profile: Partial<Profile> = {
      name: feedbackProfile?.name || "You",
      gender: feedbackProfile?.gender || gender || "",
      age: feedbackProfile?.age || age || "",
      cigarettesPerDay: feedbackProfile?.cigarettesPerDay,
      quitDate: feedbackProfile?.quitDate || quitDate,
      triggers,
      motivation: feedbackProfile?.motivation || motivation,
    };

    const userId = String(
      req.headers["x-user-id"] || req.query.userId || req.body.userId || "",
    ).trim();
    if (!userId)
      return res.status(400).json({ ok: false, error: "Missing user id" });

    // If this is the final batch, mark as closed (not deleted)
    if (isFinalBatch) {
      await planService.setStatus({
        userId,
        id: req.params.id,
        status: "closed",
      });
      return res.json({ ok: true });
    }

    const next = await planService.generateNextFromFeedback(
      userId,
      profile,
      intakeQuestions,
      answers,
    );

    return res.json({ ok: true, next } as { ok: boolean; next: PlanResponse });
  } catch (err) {
    console.error("/feedback error", err);
    return res
      .status(500)
      .json({ ok: false, error: "Failed to process feedback" });
  }
});

export const planRoutes = router;
