/**
 * Firebase Admin SDK – used for verifying Bearer tokens and Firestore on the backend.
 * (Auth routes use the client SDK in firebase.ts; protected routes use this.)
 */
import admin from "firebase-admin";

if (!admin.apps.length) {
  const credential = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    ? admin.credential.cert(
        JSON.parse(
          process.env.FIREBASE_SERVICE_ACCOUNT_JSON
        ) as admin.ServiceAccount
      )
    : admin.credential.applicationDefault();

  admin.initializeApp({ credential });
}

export const adminAuth = admin.auth();
export const adminDb = admin.firestore();
