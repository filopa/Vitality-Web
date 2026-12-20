import "server-only";

import { Storage } from "@google-cloud/storage";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { JWT } from "google-auth-library";

export const normalizeFirebasePrivateKey = (value) => {
  if (!value) return value;

  let normalized = String(value).trim();

  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1).trim();
  }

  return normalized
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n");
};

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.NEXT_PRIVATE_FIREBASE_CLIENT_EMAIL;
const privateKey = normalizeFirebasePrivateKey(
  process.env.NEXT_PRIVATE_FIREBASE_PRIVATE_KEY,
);
const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;

if (!projectId || !clientEmail || !privateKey) {
  throw new Error("Firebase Admin credentials are missing.");
}

const app =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey,
        }),
        databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
        storageBucket,
      });

export const adminAuth = getAuth(app);
export const adminRTDB = getDatabase(app);
export const adminStorage = new Storage({
  projectId,
  authClient: new JWT({
    email: clientEmail,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/devstorage.full_control"],
  }),
});
export const firebaseStorageBucket = storageBucket;

export const firebaseConfigured = true;

export default app;
