import { Request, Response, NextFunction } from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import { adminAuth } from "../firebase-admin";

export interface AuthUser {
  uid: string;
  email?: string;
  email_verified?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Verifies Firebase ID token from Authorization: Bearer <token>.
 * Attaches decoded user (uid, email) to req.user.
 */
export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid Authorization header" });
    return;
  }

  const idToken = header.slice(7);

  adminAuth
    .verifyIdToken(idToken)
    .then((decoded: DecodedIdToken) => {
      req.user = {
        uid: decoded.uid,
        email: decoded.email,
        email_verified: decoded.email_verified,
      };
      next();
    })
    .catch((err) => {
      console.error("Token verification failed:", err.code, err.message);
      res.status(401).json({ error: "Invalid or expired token" });
    });
}
