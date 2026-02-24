import { Router, Request, Response } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { requireAuth } from "../middleware/requireAuth";

const USERS_COLLECTION = "users";

const CIGARETTES_PER_DAY = [
  "1-5",
  "6-10",
  "11-20",
  "21-30",
  "30+",
] as const;
const FIRST_CIGARETTE_TIME = [
  "within_5",
  "6_30",
  "31_60",
  "after_60",
] as const;
const WHY_QUIT = [
  "health",
  "save_money",
  "family",
  "fitness",
  "personal_goal",
] as const;
const WHEN_QUIT = ["today", "within_7_days", "within_30_days"] as const;
const SITUATION_MOST = [
  "stress",
  "habit",
  "after_meals",
  "social",
  "boredom",
] as const;
const GENDER = ["male", "female", "other", "prefer_not"] as const;

export interface OnboardingPayload {
  name: string;
  age: number;
  gender: string;
  cigarettesPerDay: string;
  firstCigaretteTime: string;
  yearsSmoking: number;
  spendPerDayRm: number;
  whyQuit: string;
  motivationLevel: number;
  whenQuit: string;
  situationMost: string;
}

function validateOnboardingBody(body: unknown): {
  ok: true;
  data: OnboardingPayload;
} | { ok: false; message: string } {
  if (!body || typeof body !== "object") {
    return { ok: false, message: "Request body is required" };
  }

  const o = body as Record<string, unknown>;

  const name = o.name;
  if (typeof name !== "string" || !name.trim()) {
    return { ok: false, message: "name is required and must be a non-empty string" };
  }

  const age = o.age;
  if (typeof age !== "number" || !Number.isFinite(age) || age < 1 || age > 120) {
    return { ok: false, message: "age is required and must be a number between 1 and 120" };
  }

  const gender = o.gender;
  if (
    typeof gender !== "string" ||
    !GENDER.includes(gender as (typeof GENDER)[number])
  ) {
    return {
      ok: false,
      message: `gender is required and must be one of: ${GENDER.join(", ")}`,
    };
  }

  const cigarettesPerDay = o.cigarettesPerDay;
  if (
    typeof cigarettesPerDay !== "string" ||
    !CIGARETTES_PER_DAY.includes(cigarettesPerDay as typeof CIGARETTES_PER_DAY[number])
  ) {
    return {
      ok: false,
      message: `cigarettesPerDay must be one of: ${CIGARETTES_PER_DAY.join(", ")}`,
    };
  }

  const firstCigaretteTime = o.firstCigaretteTime;
  if (
    typeof firstCigaretteTime !== "string" ||
    !FIRST_CIGARETTE_TIME.includes(firstCigaretteTime as typeof FIRST_CIGARETTE_TIME[number])
  ) {
    return {
      ok: false,
      message: `firstCigaretteTime must be one of: ${FIRST_CIGARETTE_TIME.join(", ")}`,
    };
  }

  const yearsSmoking = o.yearsSmoking;
  if (
    typeof yearsSmoking !== "number" ||
    !Number.isFinite(yearsSmoking) ||
    yearsSmoking < 0
  ) {
    return { ok: false, message: "yearsSmoking is required and must be a non-negative number" };
  }

  const spendPerDayRm = o.spendPerDayRm;
  if (
    typeof spendPerDayRm !== "number" ||
    !Number.isFinite(spendPerDayRm) ||
    spendPerDayRm < 0
  ) {
    return { ok: false, message: "spendPerDayRm is required and must be a non-negative number" };
  }

  const whyQuit = o.whyQuit;
  if (
    typeof whyQuit !== "string" ||
    !WHY_QUIT.includes(whyQuit as typeof WHY_QUIT[number])
  ) {
    return {
      ok: false,
      message: `whyQuit must be one of: ${WHY_QUIT.join(", ")}`,
    };
  }

  const motivationLevel = o.motivationLevel;
  if (
    typeof motivationLevel !== "number" ||
    !Number.isInteger(motivationLevel) ||
    motivationLevel < 1 ||
    motivationLevel > 5
  ) {
    return {
      ok: false,
      message: "motivationLevel is required and must be an integer between 1 and 5",
    };
  }

  const whenQuit = o.whenQuit;
  if (
    typeof whenQuit !== "string" ||
    !WHEN_QUIT.includes(whenQuit as typeof WHEN_QUIT[number])
  ) {
    return {
      ok: false,
      message: `whenQuit must be one of: ${WHEN_QUIT.join(", ")}`,
    };
  }

  const situationMost = o.situationMost;
  if (
    typeof situationMost !== "string" ||
    !SITUATION_MOST.includes(situationMost as typeof SITUATION_MOST[number])
  ) {
    return {
      ok: false,
      message: `situationMost must be one of: ${SITUATION_MOST.join(", ")}`,
    };
  }

  return {
    ok: true,
    data: {
      name: (name as string).trim(),
      age: age as number,
      gender: (gender as string).trim(),
      cigarettesPerDay: cigarettesPerDay as string,
      firstCigaretteTime: firstCigaretteTime as string,
      yearsSmoking: yearsSmoking as number,
      spendPerDayRm: spendPerDayRm as number,
      whyQuit: whyQuit as string,
      motivationLevel: motivationLevel as number,
      whenQuit: whenQuit as string,
      situationMost: situationMost as string,
    },
  };
}

const router = Router();

/**
 * GET /api/users/me/onboarding
 * Returns the current user's onboarding profile if completed; otherwise 200 with data: null.
 */
router.get(
  "/me/onboarding",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const uid = req.user!.uid;
    try {
      const userRef = adminDb.collection(USERS_COLLECTION).doc(uid);
      const snapshot = await userRef.get();

      if (!snapshot.exists) {
        res.status(200).json({ data: null });
        return;
      }

      const data = snapshot.data();
      const onboarding = data?.onboarding;

      if (!onboarding || typeof onboarding !== "object") {
        res.status(200).json({ data: null });
        return;
      }

      res.status(200).json({
        data: {
          name: onboarding.name,
          age: onboarding.age,
          gender: onboarding.gender ?? null,
          cigarettesPerDay: onboarding.cigarettesPerDay,
          firstCigaretteTime: onboarding.firstCigaretteTime,
          yearsSmoking: onboarding.yearsSmoking,
          spendPerDayRm: onboarding.spendPerDayRm,
          whyQuit: onboarding.whyQuit,
          motivationLevel: onboarding.motivationLevel,
          whenQuit: onboarding.whenQuit,
          situationMost: onboarding.situationMost,
        },
      });
    } catch (err) {
      console.error("GET /api/users/me/onboarding error:", err);
      res.status(500).json({ error: "Failed to load onboarding" });
    }
  }
);

/**
 * POST /api/users/me/onboarding
 * Saves the onboarding answers for the current user (create or update).
 */
router.post(
  "/me/onboarding",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const uid = req.user!.uid;
    const validation = validateOnboardingBody(req.body);

    if (!validation.ok) {
      res.status(400).json({ message: validation.message });
      return;
    }

    const payload = validation.data;
    try {
      const userRef = adminDb.collection(USERS_COLLECTION).doc(uid);

      await userRef.set(
        {
          onboarding: {
            ...payload,
            completedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      res.status(200).json({
        success: true,
        message: "Onboarding saved",
      });
    } catch (err) {
      console.error("POST /api/users/me/onboarding error:", err);
      res.status(500).json({ error: "Failed to save onboarding" });
    }
  }
);

export const onboardingRoutes = router;
