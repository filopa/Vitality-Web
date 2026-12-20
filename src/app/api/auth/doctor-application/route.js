import { adminRTDB } from "@/lib/firebase-admin";
import { MEDICAL_SPECIALTIES } from "@/lib/medical-specialties";
import { authenticate, fail, ok } from "@/lib/server/api";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";
import {
  DOCTOR_DOCUMENT_TYPES,
  doctorDocumentObjectKey,
  doctorDocumentUploadObjectKey,
  isAllowedDoctorDocumentContentType,
  isValidDoctorApplicationId,
  MAX_DOCTOR_DOCUMENT_SIZE,
} from "@/lib/server/doctor-application-documents";
import {
  copyPrivateObject,
  deletePrivateObject,
  getPrivateObjectMetadata,
  getPrivateObjectPrefix,
  isPrivateB2Configured,
} from "@/lib/server/storage";

function hasExpectedSignature(contentType, contents) {
  if (contentType === "application/pdf") {
    return contents.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (contentType === "image/jpeg") {
    return contents[0] === 0xff && contents[1] === 0xd8 && contents[2] === 0xff;
  }
  if (contentType === "image/png") {
    return contents
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (contentType === "image/webp") {
    return (
      contents.subarray(0, 4).toString("ascii") === "RIFF" &&
      contents.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

async function cleanupPrivateApplicationUploads(uid, applicationId) {
  const results = await Promise.allSettled(
    Object.keys(DOCTOR_DOCUMENT_TYPES).flatMap((type) => [
      deletePrivateObject(
        doctorDocumentUploadObjectKey(uid, applicationId, type),
      ),
      deletePrivateObject(doctorDocumentObjectKey(uid, applicationId, type)),
    ]),
  );
  if (results.some((result) => result.status === "rejected")) {
    console.error(
      "Some incomplete private doctor application uploads could not be removed.",
    );
  }
}

function safeFileName(value) {
  return String(value ?? "")
    .split("")
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("")
    .trim()
    .slice(0, 200);
}

export async function GET(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  try {
    const snapshot = await adminRTDB
      .ref(`doctorApplications/${decoded.uid}`)
      .get();
    return ok({ application: snapshot.exists() ? snapshot.val() : null });
  } catch (err) {
    console.error("GET /api/auth/doctor-application failed:", err);
    return fail(500, "SERVER_ERROR", "Could not load your doctor application.");
  }
}

export async function POST(request) {
  const authenticated = await authenticate(request);
  if (authenticated.error) return authenticated.error;
  const { decoded, user } = authenticated;

  if (user.type === "doctor") {
    return fail(409, "ALREADY_VERIFIED", "This account is already a doctor.");
  }
  if (user.requestedType !== "doctor") {
    return fail(
      403,
      "DOCTOR_APPLICATION_UNAVAILABLE",
      "A doctor application is not enabled for this account.",
    );
  }
  if (!isPrivateB2Configured()) {
    console.error("Private B2 doctor document storage is not configured.");
    return fail(
      503,
      "STORAGE_UNAVAILABLE",
      "Private document storage is not configured.",
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_JSON", "The application details are invalid.");
  }

  const specialty = String(body?.specialty ?? "").trim();
  const licenseNumber = String(body?.licenseNumber ?? "").trim();
  const licenseIssuer = String(body?.licenseIssuer ?? "").trim();
  const licenseYear = String(body?.licenseYear ?? "").trim();
  const applicationId = String(body?.applicationId ?? "");
  const documents = body?.documents;

  if (
    !MEDICAL_SPECIALTIES.includes(specialty) ||
    licenseNumber.length < 3 ||
    licenseNumber.length > 100 ||
    licenseIssuer.length < 2 ||
    licenseIssuer.length > 150 ||
    !/^(19|20)\d{2}$/.test(licenseYear) ||
    Number(licenseYear) < 1950 ||
    Number(licenseYear) > new Date().getFullYear() ||
    !isValidDoctorApplicationId(applicationId) ||
    !documents ||
    typeof documents !== "object"
  ) {
    return fail(400, "INVALID_APPLICATION", "Complete all application fields.");
  }

  const previousSnapshot = await adminRTDB
    .ref(`doctorApplications/${decoded.uid}`)
    .get()
    .catch((err) => {
      console.error("Doctor application lookup failed:", err);
      return null;
    });
  if (!previousSnapshot) {
    return fail(
      503,
      "APPLICATION_UNAVAILABLE",
      "Could not check application status.",
    );
  }

  const previous = previousSnapshot.exists() ? previousSnapshot.val() : null;
  if (previous?.status === "pending" || previous?.status === "approved") {
    return fail(
      409,
      "APPLICATION_ALREADY_EXISTS",
      "A pending or approved application already exists.",
    );
  }
  if (previous?.applicationId === applicationId) {
    return fail(
      400,
      "APPLICATION_ID_REUSED",
      "Use a new upload session for each application.",
    );
  }

  const submissionLockRef = adminRTDB.ref(
    `doctorApplicationLocks/${decoded.uid}`,
  );
  let lockResult;
  try {
    lockResult = await runRtdbTransaction(submissionLockRef, (lock) => {
      if (lock && Number(lock.expiresAt) > Date.now()) return;
      return {
        applicationId,
        expiresAt: Date.now() + 60 * 60 * 1000,
      };
    });
  } catch (err) {
    console.error("Doctor application submission lock failed:", err);
    return fail(
      503,
      "APPLICATION_UNAVAILABLE",
      "Could not safely start your application submission.",
    );
  }
  if (!lockResult.committed) {
    return fail(
      409,
      "APPLICATION_SUBMISSION_IN_PROGRESS",
      "An application submission is already in progress.",
    );
  }

  const verifiedDocuments = {};
  const uploadedDocuments = {};
  let applicationSaved = false;

  try {
    for (const type of Object.keys(DOCTOR_DOCUMENT_TYPES)) {
      const submittedDocument = documents[type];
      const uploadKey = doctorDocumentUploadObjectKey(
        decoded.uid,
        applicationId,
        type,
      );
      const finalKey = doctorDocumentObjectKey(
        decoded.uid,
        applicationId,
        type,
      );
      const fileName = safeFileName(submittedDocument?.fileName);

      if (
        submittedDocument?.key !== uploadKey ||
        !fileName ||
        fileName.length > 200
      ) {
        await cleanupPrivateApplicationUploads(decoded.uid, applicationId);
        return fail(400, "INVALID_DOCUMENT", "A required document is missing.");
      }

      const metadata = await getPrivateObjectMetadata(uploadKey).catch(
        (error) => {
          if (
            error?.$metadata?.httpStatusCode === 404 ||
            error?.Code === "NotFound" ||
            error?.Code === "NoSuchKey"
          ) {
            return null;
          }
          throw error;
        },
      );
      if (!metadata) {
        await cleanupPrivateApplicationUploads(decoded.uid, applicationId);
        return fail(
          400,
          "DOCUMENT_NOT_UPLOADED",
          "Upload all required documents.",
        );
      }

      const contentType = String(metadata.ContentType ?? "").toLowerCase();
      const size = Number(metadata.ContentLength);

      if (
        !Number.isFinite(size) ||
        size <= 0 ||
        size > MAX_DOCTOR_DOCUMENT_SIZE ||
        !isAllowedDoctorDocumentContentType(type, contentType)
      ) {
        await cleanupPrivateApplicationUploads(decoded.uid, applicationId);
        return fail(
          400,
          "INVALID_DOCUMENT",
          "A document has an unsupported type or size.",
        );
      }

      const contents = await getPrivateObjectPrefix(uploadKey);
      if (!hasExpectedSignature(contentType, contents)) {
        await cleanupPrivateApplicationUploads(decoded.uid, applicationId);
        return fail(400, "INVALID_DOCUMENT", "A document file is not valid.");
      }

      uploadedDocuments[type] = {
        uploadKey,
        finalKey,
        fileName,
        contentType,
        size,
      };
    }

    for (const [type, document] of Object.entries(uploadedDocuments)) {
      await copyPrivateObject(
        document.uploadKey,
        document.finalKey,
        {
          applicationId,
          documentType: type,
          ownerUid: decoded.uid,
        },
        document.contentType,
      );
      verifiedDocuments[type] = {
        path: document.finalKey,
        fileName: document.fileName,
        contentType: document.contentType,
        size: document.size,
      };
    }

    const submittedAt = Date.now();
    const application = {
      storageProvider: "b2-private",
      applicationId,
      status: "pending",
      specialty,
      licenseNumber,
      licenseIssuer,
      licenseYear,
      documents: verifiedDocuments,
      submittedAt,
      updatedAt: submittedAt,
    };

    await adminRTDB.ref(`doctorApplications/${decoded.uid}`).set(application);
    applicationSaved = true;
    await adminRTDB.ref(`users/${decoded.uid}`).update({
      doctorApplicationStatus: "pending",
    });

    const oldPaths =
      previous?.storageProvider === "b2-private"
        ? Object.values(previous?.documents ?? {})
            .map((document) => document?.path)
            .filter(
              (path) =>
                typeof path === "string" &&
                path.startsWith(`doctor-verification/${decoded.uid}/`),
            )
        : [];
    if (oldPaths.length) {
      const cleanupResults = await Promise.allSettled(
        oldPaths.map((path) => deletePrivateObject(path)),
      );
      if (cleanupResults.some((result) => result.status === "rejected")) {
        console.error(
          "Some replaced doctor verification files could not be deleted.",
        );
      }
    }
    const stagedCleanupResults = await Promise.allSettled(
      Object.values(uploadedDocuments).map((document) =>
        deletePrivateObject(document.uploadKey),
      ),
    );
    if (stagedCleanupResults.some((result) => result.status === "rejected")) {
      console.error(
        "Some staged doctor verification files could not be deleted.",
      );
    }

    return ok({ application }, 201);
  } catch (err) {
    if (!applicationSaved) {
      await cleanupPrivateApplicationUploads(decoded.uid, applicationId);
    }
    console.error("POST /api/auth/doctor-application failed:", err);
    return fail(
      500,
      "SERVER_ERROR",
      "Could not submit your doctor application.",
    );
  } finally {
    try {
      await runRtdbTransaction(submissionLockRef, (lock) =>
        lock?.applicationId === applicationId ? null : undefined,
      );
    } catch (err) {
      console.error("Doctor application submission lock cleanup failed:", err);
    }
  }
}
