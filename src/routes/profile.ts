import fs from "fs";
import path from "path";
import { Router, Request, Response } from "express";
import multer from "multer";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { requireAuth } from "../middleware/requireAuth";

const USERS_COLLECTION = "users";
const UPLOAD_DIR = path.join(process.cwd(), "uploads", "avatars");
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"];

function getExtension(mimetype: string): string {
  if (mimetype === "image/jpeg") return "jpg";
  if (mimetype === "image/png") return "png";
  if (mimetype === "image/webp") return "webp";
  return "jpg";
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      cb(null, UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
      const uid = (req as Request & { user?: { uid: string } }).user?.uid ?? "unknown";
      cb(null, `${uid}.${getExtension(file.mimetype)}`);
    },
  }),
  limits: { fileSize: MAX_FILE_SIZE },
});

const ACTIVITY_STATUSES = ["active", "paused"] as const;

/**
 * GET /api/users/me/profile
 * Returns profile fields for the Profile tab: name, age, photoURL, activityStatus.
 */
const getProfile = async (req: Request, res: Response): Promise<void> => {
  const uid = req.user!.uid;
  try {
    const userRef = adminDb.collection(USERS_COLLECTION).doc(uid);
    const snapshot = await userRef.get();

    if (!snapshot.exists) {
      res.status(200).json({
        data: {
          name: null,
          age: null,
          photoURL: null,
          activityStatus: "active",
        },
      });
      return;
    }

    const data = snapshot.data()!;
    const onboarding = data.onboarding as Record<string, unknown> | undefined;

    res.status(200).json({
      data: {
        name: onboarding?.name ?? data.displayName ?? null,
        age: onboarding?.age ?? null,
        photoURL: data.photoURL ?? null,
        activityStatus:
          data.activityStatus === "paused" ? "paused" : "active",
      },
    });
  } catch (err) {
    console.error("GET /api/users/me/profile error:", err);
    res.status(500).json({ error: "Failed to load profile" });
  }
};

/**
 * PATCH /api/users/me/profile
 * Updates activityStatus and optionally name, age.
 */
const patchProfile = async (req: Request, res: Response): Promise<void> => {
  const uid = req.user!.uid;
  const body = req.body as Record<string, unknown>;

  const activityStatus = body.activityStatus;
  if (
    activityStatus !== undefined &&
    (typeof activityStatus !== "string" ||
      !ACTIVITY_STATUSES.includes(activityStatus as (typeof ACTIVITY_STATUSES)[number]))
  ) {
    res.status(400).json({
      message: 'activityStatus must be "active" or "paused"',
    });
    return;
  }

  const name = body.name;
  if (name !== undefined && typeof name !== "string") {
    res.status(400).json({ message: "name must be a string" });
    return;
  }

  const age = body.age;
  if (
    age !== undefined &&
    (typeof age !== "number" || !Number.isFinite(age) || age < 1 || age > 120)
  ) {
    res.status(400).json({ message: "age must be a number between 1 and 120" });
    return;
  }

  const updates: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (activityStatus !== undefined) {
    updates.activityStatus = activityStatus;
  }
  if (name !== undefined) {
    updates["onboarding.name"] = name.trim();
  }
  if (age !== undefined) {
    updates["onboarding.age"] = age;
  }

  try {
    const userRef = adminDb.collection(USERS_COLLECTION).doc(uid);
    await userRef.set(updates, { merge: true });

    res.status(200).json({
      success: true,
      message: "Profile updated",
    });
  } catch (err) {
    console.error("PATCH /api/users/me/profile error:", err);
    res.status(500).json({ error: "Failed to update profile" });
  }
};

/**
 * POST /api/users/me/avatar
 * Accepts multipart image, saves to server disk (uploads/avatars), saves URL in Firestore.
 * Works from phone too: phone sends the file to this backend; we store it and return a URL
 * that the app can use (same origin as the API, so it loads when the app requests it).
 */
const postAvatar = async (req: Request, res: Response): Promise<void> => {
  const uid = req.user!.uid;
  const files = (req as Request & { files?: { avatar?: Express.Multer.File[]; image?: Express.Multer.File[] } }).files;
  const file = files?.avatar?.[0] ?? files?.image?.[0];

  if (!file) {
    res.status(400).json({
      message: "No image file provided (use form field 'avatar' or 'image')",
    });
    return;
  }

  if (!ALLOWED_MIMES.includes(file.mimetype)) {
    res.status(400).json({
      message: `Invalid file type. Allowed: ${ALLOWED_MIMES.join(", ")}`,
    });
    return;
  }

  const ext = getExtension(file.mimetype);
  const filename = `${uid}.${ext}`;

  try {
    const baseUrl =
      process.env.API_BASE_URL ||
      `${req.protocol}://${req.get("host")}`;
    const photoURL = `${baseUrl}/uploads/avatars/${filename}`;

    const userRef = adminDb.collection(USERS_COLLECTION).doc(uid);
    await userRef.set(
      {
        photoURL,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    res.status(200).json({
      success: true,
      photoURL,
    });
  } catch (err) {
    console.error("POST /api/users/me/avatar error:", err);
    res.status(500).json({ error: "Failed to save avatar" });
  }
};

const router = Router();

router.get("/me/profile", requireAuth, getProfile);
router.patch("/me/profile", requireAuth, patchProfile);
const avatarUpload = upload.fields([
  { name: "avatar", maxCount: 1 },
  { name: "image", maxCount: 1 },
]);

router.post("/me/avatar", requireAuth, (req, res, next) => {
  avatarUpload(req, res, async (err: unknown) => {
    if (err && (err as { code?: string }).code === "LIMIT_FILE_SIZE") {
      res.status(400).json({ message: "File too large (max 5 MB)" });
      return;
    }
    if (err) {
      next(err);
      return;
    }
    try {
      await postAvatar(req as Request, res);
    } catch (e) {
      next(e);
    }
  });
});

export const profileRoutes = router;
