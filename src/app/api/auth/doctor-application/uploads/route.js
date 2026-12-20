import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  DOCTOR_DOCUMENT_TYPES,
  doctorDocumentObjectKey,
  doctorDocumentUploadObjectKey,
  isValidDoctorApplicationId,
} from "@/lib/server/doctor-application-documents";
import {
  deletePrivateObject,
  isPrivateB2Configured,
} from "@/lib/server/storage";

export async function DELETE(request) {
  const authenticated = await authenticate(request);
  if (authenticated.error) return authenticated.error;

  if (!isPrivateB2Configured()) {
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
  if (!isValidDoctorApplicationId(body?.applicationId)) {
    return fail(
      400,
      "INVALID_APPLICATION",
      "The application identifier is invalid.",
    );
  }

  try {
    const snapshot = await adminRTDB
      .ref(`doctorApplications/${authenticated.decoded.uid}`)
      .get();
    const application = snapshot.val();
    if (
      application?.applicationId === body.applicationId &&
      ["pending", "approved"].includes(application.status)
    ) {
      return fail(
        409,
        "APPLICATION_ALREADY_SUBMITTED",
        "Submitted application documents cannot be removed here.",
      );
    }

    await Promise.all(
      Object.keys(DOCTOR_DOCUMENT_TYPES).flatMap((type) => [
        deletePrivateObject(
          doctorDocumentUploadObjectKey(
            authenticated.decoded.uid,
            body.applicationId,
            type,
          ),
        ),
        deletePrivateObject(
          doctorDocumentObjectKey(
            authenticated.decoded.uid,
            body.applicationId,
            type,
          ),
        ),
      ]),
    );
    return ok({ removed: true });
  } catch (error) {
    console.error("DELETE /api/auth/doctor-application/uploads failed:", error);
    return fail(
      500,
      "UPLOAD_CLEANUP_FAILED",
      "Could not remove incomplete uploads.",
    );
  }
}
