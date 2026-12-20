import "dotenv/config";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const [action, uid] = process.argv.slice(2);

if (!["grant", "revoke"].includes(action) || !uid) {
  throw new Error(
    "Usage: npm run admin:set-claim -- <grant|revoke> <firebase-auth-uid>",
  );
}

function normalizePrivateKey(value) {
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
}

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.NEXT_PRIVATE_FIREBASE_CLIENT_EMAIL;
const privateKey = normalizePrivateKey(
  process.env.NEXT_PRIVATE_FIREBASE_PRIVATE_KEY,
);

if (!projectId || !clientEmail || !privateKey) {
  throw new Error("Firebase Admin credentials are missing.");
}

const app =
  getApps()[0] ??
  initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
  });
const auth = getAuth(app);
const user = await auth.getUser(uid);
const customClaims = { ...user.customClaims };

if (action === "grant") {
  customClaims.admin = true;
} else {
  delete customClaims.admin;
}

await auth.setCustomUserClaims(uid, customClaims);
console.log(`Admin claim ${action === "grant" ? "granted" : "revoked"}.`);
