import assert from "node:assert/strict";
import { deleteApp, initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
} from "firebase/auth";
import {
  connectStorageEmulator,
  getBytes,
  getStorage,
  ref,
  uploadBytes,
} from "firebase/storage";
import {
  getApps,
  initializeApp as initializeAdminApp,
} from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getStorage as getAdminStorage } from "firebase-admin/storage";

const projectId = "demo-vitality";
const bucketName = `${projectId}.appspot.com`;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST;

if (!authHost || !storageHost) {
  throw new Error(
    "Run this test through Firebase Emulator Suite so Auth and Storage emulator hosts are set.",
  );
}

process.env.STORAGE_EMULATOR_HOST = `http://${storageHost}`;

const adminApp =
  getApps()[0] ??
  initializeAdminApp({
    projectId,
    storageBucket: bucketName,
  });
const adminAuth = getAdminAuth(adminApp);
const adminBucket = getAdminStorage(adminApp).bucket(bucketName);
const clients = [];
const createdUsers = [];
const testId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const ownerUid = `storage-owner-${testId}`;
const finalPath = `doctor-verification/${ownerUid}/${testId}/license`;
const stagingPath = `doctor-verification-staging/${ownerUid}/${testId}/license`;

function createClient(name) {
  const app = initializeApp(
    {
      apiKey: "fake-api-key",
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      storageBucket: bucketName,
      appId: `1:123456789:web:${name}`,
    },
    name,
  );
  clients.push(app);

  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });

  const storage = getStorage(app);
  const [host, port] = storageHost.split(":");
  connectStorageEmulator(storage, host, Number(port));

  return { auth, storage };
}

async function createClientUser(name) {
  const client = createClient(name);
  const credential = await createUserWithEmailAndPassword(
    client.auth,
    `${name}@example.test`,
    "test-password-123",
  );
  createdUsers.push(credential.user.uid);
  return { ...client, user: credential.user };
}

async function expectDenied(operation, message) {
  await assert.rejects(operation, message);
}

const checks = [];
let owner;
let other;
let administrator;

try {
  owner = await createClientUser(`owner-${testId}`);
  other = await createClientUser(`other-${testId}`);
  administrator = await createClientUser(`admin-${testId}`);
  await adminAuth.setCustomUserClaims(administrator.user.uid, { admin: true });
  await administrator.user.getIdToken(true);

  const pdf = Uint8Array.from(Buffer.from("%PDF-1.7\nverification test"));
  const uploaded = await uploadBytes(ref(owner.storage, stagingPath), pdf, {
    contentType: "application/pdf",
  });
  checks.push([
    "owner can create a private staging document",
    async () =>
      assert.equal(uploaded.metadata.fullPath, stagingPath),
  ]);
  checks.push([
    "another user cannot read a staging document",
    async () => expectDenied(() => getBytes(ref(other.storage, stagingPath))),
  ]);
  checks.push([
    "another user cannot upload to someone else's staging path",
    async () =>
      expectDenied(() =>
        uploadBytes(ref(other.storage, stagingPath), pdf, {
          contentType: "application/pdf",
        }),
      ),
  ]);
  checks.push([
    "an applicant cannot write finalized verification documents",
    async () =>
      expectDenied(() =>
        uploadBytes(ref(owner.storage, finalPath), pdf, {
          contentType: "application/pdf",
        }),
      ),
  ]);
  checks.push([
    "an applicant cannot write outside verification storage",
    async () =>
      expectDenied(() =>
        uploadBytes(ref(owner.storage, `public/${testId}.pdf`), pdf, {
          contentType: "application/pdf",
        }),
      ),
  ]);
  checks.push([
    "selfie uploads cannot use PDF content types",
    async () =>
      expectDenied(() =>
        uploadBytes(
          ref(
            owner.storage,
            `doctor-verification-staging/${ownerUid}/${testId}/selfie`,
          ),
          pdf,
          { contentType: "application/pdf" },
        ),
      ),
  ]);
  checks.push([
    "staging uploads are limited to 10 MB",
    async () =>
      expectDenied(() =>
        uploadBytes(
          ref(
            owner.storage,
            `doctor-verification-staging/${ownerUid}/${testId}/identity`,
          ),
          new Uint8Array(10 * 1024 * 1024 + 1),
          { contentType: "image/png" },
        ),
      ),
  ]);

  await adminBucket
    .file(finalPath)
    .save(Buffer.from("%PDF-1.7\nverification test"), {
      resumable: false,
      metadata: { contentType: "application/pdf" },
    });
  checks.push([
    "the document owner can read the finalized document",
    async () =>
      assert.equal(
        (await getBytes(ref(owner.storage, finalPath))).byteLength,
        pdf.length,
      ),
  ]);
  checks.push([
    "an administrator claim grants private document read access",
    async () =>
      assert.equal(
        (await getBytes(ref(administrator.storage, finalPath))).byteLength,
        pdf.length,
      ),
  ]);
  checks.push([
    "an unrelated user cannot read a finalized document",
    async () => expectDenied(() => getBytes(ref(other.storage, finalPath))),
  ]);

  for (const [name, run] of checks) {
    await run();
    console.log(`PASS ${name}`);
  }
} finally {
  await Promise.allSettled([
    adminBucket.file(finalPath).delete({ ignoreNotFound: true }),
    adminBucket.file(stagingPath).delete({ ignoreNotFound: true }),
    adminBucket
      .file(`doctor-verification-staging/${ownerUid}/${testId}/selfie`)
      .delete({ ignoreNotFound: true }),
    adminBucket
      .file(`doctor-verification-staging/${ownerUid}/${testId}/identity`)
      .delete({ ignoreNotFound: true }),
    ...createdUsers.map((uid) => adminAuth.deleteUser(uid)),
    ...clients.map((app) => deleteApp(app)),
  ]);
}
