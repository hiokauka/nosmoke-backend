import path from "path";
import express from "express";
import cors from "cors";
import { db, auth } from "./firebase";
import authRoutes from "./routes/auth";
import { planRoutes } from "./routes/plan";
import { onboardingRoutes } from "./routes/onboarding";
import { profileRoutes } from "./routes/profile";
import { reportRoutes } from "./routes/reports";

const app = express();

app.use(cors());
app.use(express.json());

// Serve uploaded avatars (local storage); works for web and phone when they load photoURL
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

// Test route to verify Firebase connection
app.get("/health", (req, res) => {
  res.json({ status: "Server is running", firebase: "initialized" });
  console.log("Health check - Firebase auth instance:", !!auth);
});

// Auth routes
app.use("/api/auth", authRoutes);
// Plan routes (mocked)
app.use("/api/plan", planRoutes);
// User onboarding and profile (protected by Bearer token)
app.use("/api/users", onboardingRoutes);
app.use("/api/users", profileRoutes);
app.use("/api/reports", reportRoutes);

export default app;
