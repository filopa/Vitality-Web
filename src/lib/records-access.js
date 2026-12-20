export const RECORD_ACCESS_STATUS = Object.freeze({
  NONE: "none",
  PENDING: "pending",
  APPROVED: "approved",
  DECLINED: "declined",
  REVOKED: "revoked",
});

const SAFE_UID = /^[A-Za-z0-9_-]{1,128}$/;

export function isValidUid(uid) {
  return typeof uid === "string" && SAFE_UID.test(uid);
}

export function isVerifiedDoctor(user) {
  return Boolean(user && user.type === "doctor" && user.verified === true);
}

/**
 * Checks whether a user may request access to a patient's medical records.
 * Only verified doctors may request access, and never to their own records.
 */
export function canRequestRecordAccess({ requester, requesterUid, patientUid }) {
  if (!isValidUid(requesterUid) || !isValidUid(patientUid)) {
    return { allowed: false, code: "INVALID_UID", message: "Invalid user ID." };
  }
  if (requesterUid === patientUid) {
    return {
      allowed: false,
      code: "SELF_REQUEST",
      message: "You already have access to your own medical records.",
    };
  }
  if (!isVerifiedDoctor(requester)) {
    return {
      allowed: false,
      code: "VERIFIED_DOCTOR_REQUIRED",
      message: "Only verified doctors can request access to patient records.",
    };
  }
  return { allowed: true };
}

/**
 * Checks whether an actor may approve, decline, or revoke a doctor's access.
 * Only the patient who owns the records may decide.
 */
export function canDecideRecordAccess({
  actorUid,
  patientUid,
  doctorUid,
  action,
  currentRecord,
}) {
  if (
    !isValidUid(actorUid) ||
    !isValidUid(patientUid) ||
    !isValidUid(doctorUid)
  ) {
    return { allowed: false, code: "INVALID_UID", message: "Invalid user ID." };
  }
  if (actorUid !== patientUid) {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "Only the patient can manage access to their medical records.",
    };
  }
  if (!["approve", "decline", "revoke"].includes(action)) {
    return {
      allowed: false,
      code: "INVALID_ACTION",
      message: "Choose approve, decline, or revoke.",
    };
  }
  if (!currentRecord) {
    return {
      allowed: false,
      code: "REQUEST_NOT_FOUND",
      message: "No access request was found for this doctor.",
    };
  }
  if (
    action === "revoke" &&
    currentRecord.status !== RECORD_ACCESS_STATUS.APPROVED
  ) {
    return {
      allowed: false,
      code: "NOT_APPROVED",
      message: "Only approved access can be revoked.",
    };
  }
  if (
    (action === "approve" || action === "decline") &&
    currentRecord.status !== RECORD_ACCESS_STATUS.PENDING
  ) {
    return {
      allowed: false,
      code: "REQUEST_NOT_PENDING",
      message: "This access request has already been handled.",
    };
  }

  return {
    allowed: true,
    nextStatus:
      action === "approve"
        ? RECORD_ACCESS_STATUS.APPROVED
        : action === "decline"
          ? RECORD_ACCESS_STATUS.DECLINED
          : RECORD_ACCESS_STATUS.REVOKED,
  };
}

/**
 * Checks whether a viewer may view a patient's medical records / files.
 * Allowed for the patient themselves, OR a currently-verified doctor with an active approved grant.
 */
export function canViewPatientRecords({
  viewer,
  viewerUid,
  patientUid,
  accessRecord,
}) {
  if (!isValidUid(viewerUid) || !isValidUid(patientUid)) {
    return { allowed: false, code: "INVALID_UID" };
  }
  if (viewerUid === patientUid) {
    return { allowed: true, role: "owner" };
  }
  if (!isVerifiedDoctor(viewer)) {
    return { allowed: false, code: "VERIFIED_DOCTOR_REQUIRED" };
  }
  if (accessRecord?.status !== RECORD_ACCESS_STATUS.APPROVED) {
    return { allowed: false, code: "RECORD_ACCESS_REQUIRED" };
  }
  return { allowed: true, role: "doctor" };
}
