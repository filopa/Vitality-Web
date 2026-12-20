import { adminRTDB } from "@/lib/firebase-admin";
import { canViewPatientRecords, isValidUid } from "@/lib/records-access";
import { authenticate, fail, ok } from "@/lib/server/api";

export async function GET(request, { params }) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  const { patientUid } = await params;
  if (!isValidUid(patientUid)) {
    return fail(400, "INVALID_UID", "A valid patient ID is required.");
  }

  try {
    const accessSnap =
      patientUid === decoded.uid
        ? null
        : await adminRTDB
            .ref(`recordAccess/${patientUid}/${decoded.uid}`)
            .get();

    const permission = canViewPatientRecords({
      viewer: user,
      viewerUid: decoded.uid,
      patientUid,
      accessRecord: accessSnap?.val() ?? null,
    });
    if (!permission.allowed) {
      return fail(
        403,
        permission.code,
        permission.code === "VERIFIED_DOCTOR_REQUIRED"
          ? "Only verified doctors can view another user's medical records."
          : "You need the patient's approval before viewing their medical records.",
      );
    }

    const [patientSnap, recordsSnap] = await Promise.all([
      adminRTDB.ref(`users/${patientUid}`).get(),
      adminRTDB.ref(`medicalRecords/${patientUid}`).get(),
    ]);

    if (!patientSnap.exists()) {
      return fail(404, "USER_NOT_FOUND", "Patient account not found.");
    }

    const patient = patientSnap.val();
    const records = recordsSnap.exists()
      ? Object.entries(recordsSnap.val())
          .map(([id, record]) => ({ id, ...record }))
          .sort((a, b) =>
            String(b.recordDate || b.createdAt).localeCompare(
              String(a.recordDate || a.createdAt),
            ),
          )
      : [];

    return ok({
      patient: {
        uid: patientUid,
        name: patient.name || patient.username || "Patient",
        username: patient.username || "",
        gender: patient.gender || "",
        birthday: patient.birthday || "",
        vitals: patient.vitals || null,
      },
      records,
    });
  } catch (err) {
    console.error("GET /api/auth/records/patient/[patientUid] failed:", err);
    return fail(
      500,
      "RECORDS_UNAVAILABLE",
      "Could not load patient medical records.",
    );
  }
}
