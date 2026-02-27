// import { Response } from "express";
// import { v4 as uuidv4 } from "uuid";
// import { db, bucket } from "../firebase";
// import { AuthRequest } from "../middleware/auth";

// const COLLECTION = "reports";

// // ─── Upload photo to Firebase Storage ────────────────────────────────────────

// async function uploadPhoto(file: Express.Multer.File): Promise<string> {
//   const filename = `reports/${uuidv4()}-${Date.now()}.jpg`;
//   const fileRef = bucket.file(filename);

//   await fileRef.save(file.buffer, {
//     metadata: {
//       contentType: file.mimetype,
//     },
//   });

//   // Make the file publicly readable
//   await fileRef.makePublic();

//   // Return the public URL
//   return `https://storage.googleapis.com/${bucket.name}/${filename}`;
// }

// // ─── POST /api/reports ────────────────────────────────────────────────────────

// export async function createReport(req: AuthRequest, res: Response) {
//   try {
//     if (!req.file) {
//       return res.status(400).json({ success: false, message: "Photo is required" });
//     }

//     const {
//       description = "",
//       latitude,
//       longitude,
//       locationName = "",
//       zoneName = "",
//       timestamp,
//     } = req.body;

//     if (!latitude || !longitude) {
//       return res.status(400).json({ success: false, message: "latitude and longitude are required" });
//     }

//     const lat = parseFloat(latitude);
//     const lon = parseFloat(longitude);
//     if (isNaN(lat) || isNaN(lon)) {
//       return res.status(400).json({ success: false, message: "latitude and longitude must be valid numbers" });
//     }

//     // Upload photo first
//     const photoUrl = await uploadPhoto(req.file);

//     const reportData = {
//       reporterUid:     req.user!.uid,
//       reporterName:    req.user!.name  || req.body.reporterName  || "Anonymous",
//       reporterContact: req.user!.email || req.body.reporterContact || "",
//       description,
//       photoUrl,
//       location: {
//         latitude: lat,
//         longitude: lon,
//       },
//       locationName,
//       zoneName,
//       timestamp: timestamp || new Date().toISOString(),
//       createdAt: new Date().toISOString(),
//     };

//     const docRef = await db.collection(COLLECTION).add(reportData);

//     return res.status(201).json({
//       success: true,
//       message: "Report submitted successfully",
//       data: { id: docRef.id, ...reportData },
//     });

//   } catch (err) {
//     console.error("[createReport]", err);
//     return res.status(500).json({ success: false, message: "Failed to save report" });
//   }
// }

// // ─── GET /api/reports ─────────────────────────────────────────────────────────

// export async function getReports(req: AuthRequest, res: Response) {
//   try {
//     const snapshot = await db
//       .collection(COLLECTION)
//       .orderBy("createdAt", "desc")
//       .limit(200)
//       .get();

//     const reports = snapshot.docs.map((doc) => ({
//       id: doc.id,
//       ...doc.data(),
//     }));

//     return res.json({ success: true, data: reports });

//   } catch (err) {
//     console.error("[getReports]", err);
//     return res.status(500).json({ success: false, message: "Failed to fetch reports" });
//   }
// }

// // ─── GET /api/reports/:id ─────────────────────────────────────────────────────

// export async function getReportById(req: AuthRequest, res: Response) {
//   try {
//     const doc = await db.collection(COLLECTION).doc(req.params.id).get();

//     if (!doc.exists) {
//       return res.status(404).json({ success: false, message: "Report not found" });
//     }

//     return res.json({ success: true, data: { id: doc.id, ...doc.data() } });

//   } catch (err) {
//     console.error("[getReportById]", err);
//     return res.status(500).json({ success: false, message: "Failed to fetch report" });
//   }
// }

// // ─── DELETE /api/reports/:id ──────────────────────────────────────────────────

// export async function deleteReport(req: AuthRequest, res: Response) {
//   try {
//     const doc = await db.collection(COLLECTION).doc(req.params.id).get();

//     if (!doc.exists) {
//       return res.status(404).json({ success: false, message: "Report not found" });
//     }

//     // Only the reporter or an admin can delete
//     const data = doc.data()!;
//     if (data.reporterUid !== req.user!.uid) {
//       return res.status(403).json({ success: false, message: "Forbidden" });
//     }

//     // Delete photo from Storage
//     if (data.photoUrl) {
//       try {
//         const filename = decodeURIComponent(data.photoUrl.split(`/${bucket.name}/`)[1]);
//         await bucket.file(filename).delete();
//       } catch {
//         console.warn("[deleteReport] Could not delete photo from storage");
//       }
//     }

//     await db.collection(COLLECTION).doc(req.params.id).delete();

//     return res.json({ success: true, message: "Report deleted" });

//   } catch (err) {
//     console.error("[deleteReport]", err);
//     return res.status(500).json({ success: false, message: "Failed to delete report" });
//   }
// }