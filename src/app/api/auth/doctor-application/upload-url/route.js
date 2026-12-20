import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  doctorDocumentUploadObjectKey,
  isAllowedDoctorDocumentContentType,
  isValidDoctorApplicationId,
  isValidDoctorDocumentType,
  MAX_DOCTOR_DOCUMENT_SIZE,
} from "@/lib/server/doctor-application-documents";
import {
  createPrivatePresignedPut,
  isPrivateB2Configured,
} from "@/lib/server/storage";

export async function POST(request) {
  const authenticated = await authenticate(request);
  if (authenticated.error) return authenticated.error;

  const { decoded, user } = authenticated;
  if (user.type === "doctor" || user.requestedType !== "doctor") {
    return fail(
      403,
      "DOCTOR_APPLICATION_UNAVAILABLE",
      "A doctor application is not enabled for this account.",
    );
  }
  if (!isPrivateB2Configured()) {
    console.error(
      "Private doctor document storage is not configured or uses the public media bucket.",
    );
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
    return fail(400, "INVALID_JSON", "The upload details are invalid.");
  }

  const applicationId = body?.applicationId;
  const documentType = body?.documentType;
  const contentType =
    typeof body?.contentType === "string" ? body.contentType.toLowerCase() : "";
  const size = body?.size;

  if (
    !isValidDoctorApplicationId(applicationId) ||
    !isValidDoctorDocumentType(documentType) ||
    !isAllowedDoctorDocumentContentType(documentType, contentType) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > MAX_DOCTOR_DOCUMENT_SIZE
  ) {
    return fail(
      400,
      "INVALID_UPLOAD",
      "The document upload details are invalid.",
    );
  }

  try {
    const applicationSnapshot = await adminRTDB
      .ref(`doctorApplications/${decoded.uid}`)
      .get();
    const application = applicationSnapshot.val();
    if (
      application?.status === "pending" ||
      application?.status === "approved"
    ) {
      return fail(
        409,
        "APPLICATION_ALREADY_EXISTS",
        "A pending or approved application already exists.",
      );
    }

    const key = doctorDocumentUploadObjectKey(
      decoded.uid,
      applicationId,
      documentType,
    );
    const upload = await createPrivatePresignedPut({
      key,
      contentType,
      size,
    });
    return ok({ key, ...upload });
  } catch (error) {
    console.error(
      "POST /api/auth/doctor-application/upload-url failed:",
      error,
    );
    return fail(500, "UPLOAD_URL_FAILED", "Could not prepare document upload.");
  }
}
