import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  deleteObject,
  deletePrivateObject,
  getPrivateObjectMetadata,
} from "@/lib/server/storage";
import {
  getOwnedKey,
  isOwnedPrivateKey,
  validateUploadRequest,
} from "@/lib/server/upload-policy";

const CATEGORIES = new Set([
  "Lab analysis",
  "Radiology",
  "Prescription",
  "Doctor report",
  "Scan",
  "Other",
]);

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export async function GET(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  try {
    const snap = await adminRTDB.ref(`medicalRecords/${decoded.uid}`).get();
    const records = snap.exists()
      ? Object.entries(snap.val())
          .map(([id, record]) => ({ id, ...record }))
          .sort((a, b) =>
            String(b.recordDate || b.createdAt).localeCompare(
              String(a.recordDate || a.createdAt),
            ),
          )
      : [];

    return ok({ records });
  } catch (error) {
    console.error("GET medical records failed:", error);
    return fail(500, "RECORDS_UNAVAILABLE", "Could not load medical records.");
  }
}

export async function POST(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(400, "BAD_REQUEST", "The request body must be an object.");
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category =
    typeof body.category === "string" ? body.category.trim() : "";
  const recordDate =
    typeof body.recordDate === "string" ? body.recordDate.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";

  if (!title) return fail(400, "TITLE_REQUIRED", "Enter a report title.");
  if (title.length > 100)
    return fail(
      400,
      "TITLE_TOO_LONG",
      "The title must be 100 characters or fewer.",
    );
  if (!validDate(recordDate))
    return fail(400, "INVALID_DATE", "Enter a valid report date.");
  if (!CATEGORIES.has(category)) {
    return fail(400, "INVALID_CATEGORY", "Select a valid report category.");
  }
  if (notes.length > 500)
    return fail(
      400,
      "NOTES_TOO_LONG",
      "Notes must be 500 characters or fewer.",
    );
  if (body.media?.provider !== "b2-private")
    return fail(400, "FILE_REQUIRED", "Upload a PDF or image for this report.");

  const key = typeof body.media.key === "string" ? body.media.key : "";
  const upload = validateUploadRequest({
    kind: "medical-report",
    contentType: body.media.contentType,
    size: body.media.size,
  });
  if (upload.error) {
    return fail(upload.error.status, upload.error.code, upload.error.message);
  }

  if (!isOwnedPrivateKey(key, "medical-report", decoded.uid)) {
    return fail(
      403,
      "UPLOAD_NOT_OWNED",
      "That file does not belong to this account.",
    );
  }

  let verifiedContentType = upload.contentType;
  let verifiedSize = upload.size;
  try {
    const meta = await getPrivateObjectMetadata(key);
    if (meta?.ContentLength && Number(meta.ContentLength) > 0) {
      verifiedSize = Number(meta.ContentLength);
    }
    if (meta?.ContentType && typeof meta.ContentType === "string") {
      verifiedContentType = meta.ContentType.split(";")[0].trim();
    }
  } catch (metaError) {
    console.error("Private medical record metadata check failed:", metaError);
    return fail(
      400,
      "UPLOAD_NOT_FOUND",
      "The uploaded file could not be verified. Please upload it again.",
    );
  }

  const storedMedia = {
    provider: "b2-private",
    key,
    fileName:
      typeof body.media.fileName === "string"
        ? body.media.fileName.slice(0, 255)
        : "Medical report",
    contentType: verifiedContentType,
    size: verifiedSize,
  };

  const recordRef = adminRTDB.ref(`medicalRecords/${decoded.uid}`).push();
  const record = {
    title,
    category,
    recordDate,
    notes,
    media: storedMedia,
    createdAt: new Date().toISOString(),
  };

  if (!recordRef.key) {
    return fail(500, "RECORD_ID_FAILED", "Could not create a report.");
  }
  try {
    await recordRef.set(record);
  } catch (error) {
    console.error("Saving medical record failed:", error);
    return fail(500, "RECORD_SAVE_FAILED", "Could not save the report.");
  }
  return ok({ record: { id: recordRef.key, ...record } }, 201);
}

export async function PATCH(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    return fail(400, "BAD_REQUEST", "A valid report id is required.");
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category =
    typeof body.category === "string" ? body.category.trim() : "";
  const recordDate =
    typeof body.recordDate === "string" ? body.recordDate.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";

  if (!title) return fail(400, "TITLE_REQUIRED", "Enter a report title.");
  if (title.length > 100) {
    return fail(
      400,
      "TITLE_TOO_LONG",
      "The title must be 100 characters or fewer.",
    );
  }
  if (!validDate(recordDate)) {
    return fail(400, "INVALID_DATE", "Enter a valid report date.");
  }
  if (!CATEGORIES.has(category)) {
    return fail(400, "INVALID_CATEGORY", "Select a valid report category.");
  }
  if (notes.length > 500) {
    return fail(
      400,
      "NOTES_TOO_LONG",
      "Notes must be 500 characters or fewer.",
    );
  }

  const recordRef = adminRTDB.ref(`medicalRecords/${decoded.uid}/${id}`);
  try {
    const snap = await recordRef.get();
    if (!snap.exists()) {
      return fail(404, "RECORD_NOT_FOUND", "Medical report not found.");
    }
    const updates = {
      title,
      category,
      recordDate,
      notes,
      updatedAt: new Date().toISOString(),
    };
    await recordRef.update(updates);
    return ok({ record: { id, ...snap.val(), ...updates } });
  } catch (err) {
    console.error("PATCH medical record failed:", err);
    return fail(500, "RECORD_UPDATE_FAILED", "Could not update the report.");
  }
}

export async function DELETE(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(400, "BAD_REQUEST", "The request body must be an object.");
  }

  const id = typeof body.id === "string" ? body.id : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    return fail(400, "BAD_REQUEST", "A valid report id is required.");
  }

  const recordRef = adminRTDB.ref(`medicalRecords/${decoded.uid}/${id}`);
  let record;
  try {
    const snap = await recordRef.get();
    if (!snap.exists())
      return fail(404, "RECORD_NOT_FOUND", "Medical report not found.");
    record = snap.val();
    await recordRef.remove();
  } catch (error) {
    console.error("Deleting medical record failed:", error);
    return fail(500, "RECORD_DELETE_FAILED", "Could not delete the report.");
  }

  let storageCleanupWarning = false;
  if (record.media?.provider === "b2-private") {
    if (isOwnedPrivateKey(record.media.key, "medical-report", decoded.uid)) {
      try {
        await deletePrivateObject(record.media.key);
      } catch (deleteError) {
        console.error(
          "Private medical report storage cleanup failed:",
          deleteError,
        );
        storageCleanupWarning = true;
      }
    } else if (record.media.key) {
      storageCleanupWarning = true;
    }
  } else {
    const ownedMediaKey = getOwnedKey(
      record.media?.publicUrl,
      "medical-report",
      decoded.uid,
    );
    if (record.media?.key && ownedMediaKey !== record.media.key) {
      storageCleanupWarning = true;
    } else if (ownedMediaKey) {
      try {
        await deleteObject(ownedMediaKey);
      } catch (deleteError) {
        console.error("Medical report storage cleanup failed:", deleteError);
        storageCleanupWarning = true;
      }
    }
  }

  return ok({ id, storageCleanupWarning });
}
