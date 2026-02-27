import fs from "fs";
import path from "path";
import { Router, Request, Response } from "express";
import multer from "multer";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { requireAuth } from "../middleware/requireAuth";
import { analyzeSmokingPhoto } from "../services/gemini";

const REPORTS_COLLECTION = "reports";
const UPLOAD_DIR = path.join(process.cwd(), "uploads", "reports");
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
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
    filename: (_req, file, cb) => {
      const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      cb(null, `${unique}.${getExtension(file.mimetype)}`);
    },
  }),
  limits: { fileSize: MAX_FILE_SIZE },
});

// ─── POST /api/reports ────────────────────────────────────────────────────────

const createReport = async (req: Request, res: Response): Promise<void> => {
  const uid = req.user!.uid;
  const file = (req as Request & { file?: Express.Multer.File }).file;

  if (!file) {
    res.status(400).json({ message: "Photo is required (use form field 'photo')" });
    return;
  }

  if (!ALLOWED_MIMES.includes(file.mimetype)) {
    res.status(400).json({ message: `Invalid file type. Allowed: ${ALLOWED_MIMES.join(", ")}` });
    return;
  }

  const { description = "", latitude, longitude, locationName = "", zoneName = "", timestamp } = req.body as Record<string, string>;

  if (!latitude || !longitude) {
    res.status(400).json({ message: "latitude and longitude are required" });
    return;
  }

  const lat = parseFloat(latitude);
  const lon = parseFloat(longitude);
  if (isNaN(lat) || isNaN(lon)) {
    res.status(400).json({ message: "latitude and longitude must be valid numbers" });
    return;
  }

  try {
    const baseUrl = process.env.API_BASE_URL || `${req.protocol}://${req.get("host")}`;
    const photoURL = `${baseUrl}/uploads/reports/${file.filename}`;

    // ─── Analyze photo with Gemini ────────────────────────────────────────────
    let aiAnalysis = "";
    try {
      aiAnalysis = await analyzeSmokingPhoto(file.path);
      console.log("[Gemini]", aiAnalysis);
    } catch (aiErr) {
      console.warn("[Gemini] Analysis failed, continuing without it:", aiErr);
    }

    const reportData = {
      reporterUid: uid,
      description: description.trim(),
      photoURL,
      aiAnalysis,
      locationName,
      zoneName,
      latitude: String(lat),
      longitude: String(lon),
      timestamp: timestamp || new Date().toISOString(),
      createdAt: FieldValue.serverTimestamp(),
    };

    const docRef = await adminDb.collection(REPORTS_COLLECTION).add(reportData);

    res.status(201).json({
      success: true,
      message: "Report submitted successfully",
      data: { id: docRef.id, ...reportData, createdAt: new Date().toISOString() },
    });
  } catch (err) {
    console.error("POST /api/reports error:", err);
    res.status(500).json({ error: "Failed to save report" });
  }
};

// ─── GET /api/reports ─────────────────────────────────────────────────────────

const getReports = async (_req: Request, res: Response): Promise<void> => {
  try {
    const snapshot = await adminDb
      .collection(REPORTS_COLLECTION)
      .orderBy("createdAt", "desc")
      .limit(200)
      .get();

    const reports = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    res.status(200).json({ success: true, data: reports });
  } catch (err) {
    console.error("GET /api/reports error:", err);
    res.status(500).json({ error: "Failed to fetch reports" });
  }
};

// ─── GET /api/reports/:id ─────────────────────────────────────────────────────

const getReportById = async (req: Request, res: Response): Promise<void> => {
  try {
    const doc = await adminDb.collection(REPORTS_COLLECTION).doc(req.params.id as string).get();

    if (!doc.exists) {
      res.status(404).json({ message: "Report not found" });
      return;
    }

    res.status(200).json({ success: true, data: { id: doc.id, ...doc.data() } });
  } catch (err) {
    console.error("GET /api/reports/:id error:", err);
    res.status(500).json({ error: "Failed to fetch report" });
  }
};

// ─── DELETE /api/reports/:id ──────────────────────────────────────────────────

const deleteReport = async (req: Request, res: Response): Promise<void> => {
  const uid = req.user!.uid;

  try {
    const docRef = adminDb.collection(REPORTS_COLLECTION).doc(req.params.id as string);
    const doc = await docRef.get();

    if (!doc.exists) {
      res.status(404).json({ message: "Report not found" });
      return;
    }

    const data = doc.data()!;
    if (data.reporterUid !== uid) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    try {
      const filename = path.basename(data.photoURL as string);
      fs.unlinkSync(path.join(UPLOAD_DIR, filename));
    } catch {
      console.warn("Could not delete photo file from disk");
    }

    await docRef.delete();

    res.status(200).json({ success: true, message: "Report deleted" });
  } catch (err) {
    console.error("DELETE /api/reports/:id error:", err);
    res.status(500).json({ error: "Failed to delete report" });
  }
};

// ─── Router ───────────────────────────────────────────────────────────────────

const router = Router();

router.get("/", requireAuth, getReports);
router.get("/:id", requireAuth, getReportById);
router.delete("/:id", requireAuth, deleteReport);

router.post("/", requireAuth, (req, res, next) => {
  upload.single("photo")(req, res, async (err: unknown) => {
    if (err && (err as { code?: string }).code === "LIMIT_FILE_SIZE") {
      res.status(400).json({ message: "File too large (max 10 MB)" });
      return;
    }
    if (err) { next(err); return; }
    try {
      await createReport(req as Request, res);
    } catch (e) {
      next(e);
    }
  });
});

export const reportRoutes = router;