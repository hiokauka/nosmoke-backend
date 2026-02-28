import { Router, Request, Response } from "express";
import { auth } from "../firebase";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithCredential,
  GoogleAuthProvider,
} from "firebase/auth";
import { adminDb } from "../firebase-admin";
import { FieldValue } from "firebase-admin/firestore";

const router = Router();
const USERS_COLLECTION = "users";

// Sign up with email and password
router.post("/signup", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const userCredential = await createUserWithEmailAndPassword(
      auth,
      email,
      password
    );

    const user = userCredential.user;
    const token = await user.getIdToken();

    // Create user document in Firestore
    try {
      await adminDb.collection(USERS_COLLECTION).doc(user.uid).set({
        email: user.email,
        displayName: user.displayName || null,
        photoURL: user.photoURL || null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (firestoreError) {
      console.error("Failed to create user document in Firestore:", firestoreError);
      // Continue anyway - the user auth was created successfully
    }

    res.status(201).json({
      success: true,
      message: "User created successfully",
      data: {
        uid: user.uid,
        email: user.email,
        token,
      },
    });
  } catch (error: any) {
    console.error("Signup error:", error);

    let errorMessage = "Failed to create account";
    if (error.code === "auth/email-already-in-use") {
      errorMessage = "Email is already registered";
    } else if (error.code === "auth/invalid-email") {
      errorMessage = "Invalid email address";
    } else if (error.code === "auth/weak-password") {
      errorMessage = "Password is too weak";
    }

    res.status(400).json({
      success: false,
      message: errorMessage,
      error: error.code,
    });
  }
});

// Sign in with email and password
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const userCredential = await signInWithEmailAndPassword(
      auth,
      email,
      password
    );

    const user = userCredential.user;
    const token = await user.getIdToken();

    res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        uid: user.uid,
        email: user.email,
        token,
      },
    });
  } catch (error: any) {
    console.error("Login error:", error);

    let errorMessage = "Failed to login";
    if (error.code === "auth/user-not-found") {
      errorMessage = "No account found with this email";
    } else if (error.code === "auth/wrong-password") {
      errorMessage = "Incorrect password";
    } else if (error.code === "auth/invalid-email") {
      errorMessage = "Invalid email address";
    } else if (error.code === "auth/invalid-credential") {
      errorMessage = "Invalid email or password";
    }

    res.status(401).json({
      success: false,
      message: errorMessage,
      error: error.code,
    });
  }
});

// Sign in with Google
router.post("/google", async (req: Request, res: Response) => {
  try {
    const { idToken, accessToken } = req.body;

    let credential;
    
    if (idToken) {
      // If we have an idToken, use it directly
      credential = GoogleAuthProvider.credential(idToken);
    } else if (accessToken) {
      // If only accessToken, fetch idToken from Google's API
      // This is needed for web implicit flow which only returns accessToken
      try {
        const tokenResponse = await fetch(
          `https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${accessToken}`
        );
        const tokenData = await tokenResponse.json();
        
        if (tokenData.error) {
          throw new Error(`Google tokeninfo error: ${tokenData.error_description}`);
        }
        
        console.log("[Google Auth] Token info retrieved, using accessToken for Firebase");
        // Use accessToken directly with Firebase (it will validate with Google)
        credential = GoogleAuthProvider.credential(null, accessToken);
      } catch (fetchErr: any) {
        console.error("[Google Auth] Failed to validate accessToken:", fetchErr);
        throw new Error("Failed to validate Google token");
      }
    } else {
      return res.status(400).json({
        success: false,
        message: "Google ID token or access token is required",
      });
    }

    // Sign in with the credential on the backend
    const userCredential = await signInWithCredential(auth, credential);
    const user = userCredential.user;
    const token = await user.getIdToken();

    // Create or update user document in Firestore
    try {
      const userDocRef = adminDb.collection(USERS_COLLECTION).doc(user.uid);
      const userDoc = await userDocRef.get();
      
      if (!userDoc.exists) {
        // New user - create document with createdAt
        await userDocRef.set({
          email: user.email,
          displayName: user.displayName || null,
          photoURL: user.photoURL || null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        // Existing user - just update profile info
        await userDocRef.update({
          email: user.email,
          displayName: user.displayName || null,
          photoURL: user.photoURL || null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    } catch (firestoreError) {
      console.error("Failed to create/update user document in Firestore:", firestoreError);
      // Continue anyway - the user auth was successful
    }

    res.status(200).json({
      success: true,
      message: "Google login successful",
      data: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        token,
      },
    });
  } catch (error: any) {
    console.error("Google auth error:", error);
    res.status(401).json({
      success: false,
      message: "Google authentication failed",
      error: error.code || error.message,
    });
  }
});

// Sign out
router.post("/logout", async (req: Request, res: Response) => {
  try {
    await auth.signOut();
    res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error: any) {
    console.error("Logout error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to logout",
      error: error.code,
    });
  }
});

export default router;
