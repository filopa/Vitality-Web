import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import {
  doctorDocumentObjectKey,
  isValidDoctorApplicationId,
  isValidDoctorDocumentType,
} from "@/lib/server/doctor-application-documents";
import {
  createPrivatePresignedGet,
  isPrivateB2Configured,
} from "@/lib/server/storage";

const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export async function GET(request, { params }) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const { uid, type } = await params;
  if (!UID_PATTERN.test(uid) || !isValidDoctorDocumentType(type)) {
    return fail(400, "INVALID_DOCUMENT", "The document identifier is invalid.");
  }
  if (!isPrivateB2Configured()) {
    return fail(
      503,
      "STORAGE_UNAVAILABLE",
      "Private document storage is not configured.",
    );
  }

  try {
    const snapshot = await adminRTDB.ref(`doctorApplications/${uid}`).get();
    const application = snapshot.val();
    if (
      !application ||
      !["pending", "approved", "rejected"].includes(application.status) ||
      application.storageProvider !== "b2-private" ||
      !isValidDoctorApplicationId(application.applicationId)
    ) {
      return fail(404, "DOCUMENT_NOT_FOUND", "This document was not found.");
    }

    const expectedKey = doctorDocumentObjectKey(
      uid,
      application.applicationId,
      type,
    );
    const document = application.documents?.[type];
    if (document?.path !== expectedKey) {
      return fail(404, "DOCUMENT_NOT_FOUND", "This document was not found.");
    }

    const signed = await createPrivatePresignedGet({
      key: expectedKey,
      contentType: document.contentType,
    });
    return ok({
      ...signed,
      contentType: document.contentType || "application/octet-stream",
      fileName: document.fileName || type,
    });
  } catch (error) {
    console.error(
      "GET /api/admin/doctor-applications/[uid]/documents/[type] failed:",
      error,
    );
    return fail(500, "DOCUMENT_UNAVAILABLE", "Could not open this document.");
  }
}
