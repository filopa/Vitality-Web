import { adminRTDB } from "@/lib/firebase-admin";
import { canViewPatientRecords, isValidUid } from "@/lib/records-access";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  createPrivatePresignedGet,
  isPrivateB2Configured,
} from "@/lib/server/storage";
import { isOwnedPrivateKey } from "@/lib/server/upload-policy";

export async function GET(request, { params }) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  const { id } = await params;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    return fail(400, "INVALID_RECORD", "A valid report id is required.");
  }

  const requestedPatientUid = (
    new URL(request.url).searchParams.get("patientUid") ?? ""
  ).trim();
  const ownerUid = requestedPatientUid || decoded.uid;
  if (!isValidUid(ownerUid)) {
    return fail(400, "INVALID_UID", "A valid patient ID is required.");
  }

  try {
    if (ownerUid !== decoded.uid) {
      const accessSnap = await adminRTDB
        .ref(`recordAccess/${ownerUid}/${decoded.uid}`)
        .get();
      const permission = canViewPatientRecords({
        viewer: user,
        viewerUid: decoded.uid,
        patientUid: ownerUid,
        accessRecord: accessSnap.val() ?? null,
      });
      if (!permission.allowed) {
        return fail(
          403,
          permission.code,
          "You do not have permission to view this medical report.",
        );
      }
    }

    const snap = await adminRTDB
      .ref(`medicalRecords/${ownerUid}/${id}`)
      .get();
    if (!snap.exists()) {
      return fail(404, "RECORD_NOT_FOUND", "Medical report not found.");
    }
    const record = snap.val();
    const media = record?.media;
    if (!media) {
      return fail(404, "FILE_NOT_FOUND", "Report file not found.");
    }

    if (media.provider === "b2-private") {
      if (!isPrivateB2Configured()) {
        return fail(
          503,
          "STORAGE_UNAVAILABLE",
          "Private document storage is not configured.",
        );
      }
      if (!isOwnedPrivateKey(media.key, "medical-report", ownerUid)) {
        return fail(403, "UPLOAD_NOT_OWNED", "Report file is inaccessible.");
      }
      const signed = await createPrivatePresignedGet({
        key: media.key,
        contentType: media.contentType,
      });
      if (ownerUid !== decoded.uid) {
        await adminRTDB
          .ref(`recordAccessLogs/${ownerUid}`)
          .push({
            doctorUid: decoded.uid,
            doctorName: user?.name || user?.username || "Verified Doctor",
            recordId: id,
            recordTitle: record.title || "Medical report",
            action: "viewed_file",
            at: Date.now(),
          })
          .catch((logErr) =>
            console.error("Record access audit log failed:", logErr),
          );
      }
      return ok({
        downloadUrl: signed.downloadUrl,
        expiresIn: signed.expiresIn,
        contentType: media.contentType || "application/octet-stream",
        fileName: media.fileName || "Medical report",
      });
    }

    if (media.publicUrl) {
      if (ownerUid !== decoded.uid) {
        await adminRTDB
          .ref(`recordAccessLogs/${ownerUid}`)
          .push({
            doctorUid: decoded.uid,
            doctorName: user?.name || user?.username || "Verified Doctor",
            recordId: id,
            recordTitle: record.title || "Medical report",
            action: "viewed_file",
            at: Date.now(),
          })
          .catch((logErr) =>
            console.error("Record access audit log failed:", logErr),
          );
      }
      return ok({
        downloadUrl: media.publicUrl,
        contentType: media.contentType || "application/octet-stream",
        fileName: media.fileName || "Medical report",
      });
    }

    return fail(404, "FILE_NOT_FOUND", "Report file not found.");
  } catch (err) {
    console.error("GET /api/auth/records/[id]/file failed:", err);
    return fail(
      500,
      "FILE_UNAVAILABLE",
      "Could not open this medical report.",
    );
  }
}
