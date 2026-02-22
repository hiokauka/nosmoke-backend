import express from "express";
import cors from "cors";
import { db, auth } from "./firebase";
import authRoutes from "./routes/auth";
import { planRoutes } from "./routes/plan";

const app = express();

app.use(cors());
app.use(express.json());

// Test route to verify Firebase connection
app.get("/health", (req, res) => {
  res.json({ status: "Server is running", firebase: "initialized" });
  console.log("Health check - Firebase auth instance:", !!auth);
});

// Auth routes
app.use("/api/auth", authRoutes);
// Plan routes (mocked)
app.use("/api/plan", planRoutes);

export default app;
