import assert from "node:assert/strict";
import test from "node:test";
import {
  canDecideRecordAccess,
  canRequestRecordAccess,
  canViewPatientRecords,
  isVerifiedDoctor,
  RECORD_ACCESS_STATUS,
} from "./records-access.js";
import { isStrongPassword, validateBirthday } from "./validations.js";

const verifiedDoctor = { type: "doctor", verified: true };
const unverifiedDoctor = { type: "doctor", verified: false };
const regularMember = { type: "user", verified: false };
const spoofedMember = { type: "user", verified: true };

test("only verified doctors pass isVerifiedDoctor", () => {
  assert.equal(isVerifiedDoctor(verifiedDoctor), true);
  assert.equal(isVerifiedDoctor(unverifiedDoctor), false);
  assert.equal(isVerifiedDoctor(regularMember), false);
  assert.equal(isVerifiedDoctor(spoofedMember), false);
  assert.equal(isVerifiedDoctor(null), false);
});

test("canRequestRecordAccess enforces verified doctor role, non-self, and safe UIDs", () => {
  assert.deepEqual(
    canRequestRecordAccess({
      requester: regularMember,
      requesterUid: "user_1",
      patientUid: "patient_1",
    }),
    {
      allowed: false,
      code: "VERIFIED_DOCTOR_REQUIRED",
      message: "Only verified doctors can request access to patient records.",
    },
  );

  assert.equal(
    canRequestRecordAccess({
      requester: unverifiedDoctor,
      requesterUid: "doc_unverified",
      patientUid: "patient_1",
    }).code,
    "VERIFIED_DOCTOR_REQUIRED",
  );

  assert.equal(
    canRequestRecordAccess({
      requester: verifiedDoctor,
      requesterUid: "doc_1",
      patientUid: "doc_1",
    }).code,
    "SELF_REQUEST",
  );

  assert.equal(
    canRequestRecordAccess({
      requester: verifiedDoctor,
      requesterUid: "doc_1",
      patientUid: "patient_1/type",
    }).code,
    "INVALID_UID",
  );

  assert.deepEqual(
    canRequestRecordAccess({
      requester: verifiedDoctor,
      requesterUid: "doc_1",
      patientUid: "patient_1",
    }),
    { allowed: true },
  );
});

test("canDecideRecordAccess restricts approve/decline/revoke strictly to the patient and valid state transitions", () => {
  const pending = { status: RECORD_ACCESS_STATUS.PENDING };
  const approved = { status: RECORD_ACCESS_STATUS.APPROVED };
  const declined = { status: RECORD_ACCESS_STATUS.DECLINED };

  // Doctor cannot approve their own request
  assert.equal(
    canDecideRecordAccess({
      actorUid: "doc_1",
      patientUid: "patient_1",
      doctorUid: "doc_1",
      action: "approve",
      currentRecord: pending,
    }).code,
    "FORBIDDEN",
  );

  // Patient approves pending -> approved
  assert.deepEqual(
    canDecideRecordAccess({
      actorUid: "patient_1",
      patientUid: "patient_1",
      doctorUid: "doc_1",
      action: "approve",
      currentRecord: pending,
    }),
    { allowed: true, nextStatus: RECORD_ACCESS_STATUS.APPROVED },
  );

  // Patient declines pending -> declined
  assert.deepEqual(
    canDecideRecordAccess({
      actorUid: "patient_1",
      patientUid: "patient_1",
      doctorUid: "doc_1",
      action: "decline",
      currentRecord: pending,
    }),
    { allowed: true, nextStatus: RECORD_ACCESS_STATUS.DECLINED },
  );

  // Patient cannot re-approve an already declined request
  assert.equal(
    canDecideRecordAccess({
      actorUid: "patient_1",
      patientUid: "patient_1",
      doctorUid: "doc_1",
      action: "approve",
      currentRecord: declined,
    }).code,
    "REQUEST_NOT_PENDING",
  );

  // Patient can revoke approved -> revoked
  assert.deepEqual(
    canDecideRecordAccess({
      actorUid: "patient_1",
      patientUid: "patient_1",
      doctorUid: "doc_1",
      action: "revoke",
      currentRecord: approved,
    }),
    { allowed: true, nextStatus: RECORD_ACCESS_STATUS.REVOKED },
  );

  // Cannot revoke a pending request
  assert.equal(
    canDecideRecordAccess({
      actorUid: "patient_1",
      patientUid: "patient_1",
      doctorUid: "doc_1",
      action: "revoke",
      currentRecord: pending,
    }).code,
    "NOT_APPROVED",
  );
});

test("canViewPatientRecords enforces owner or verified doctor with active approval", () => {
  // Owner always allowed
  assert.deepEqual(
    canViewPatientRecords({
      viewer: regularMember,
      viewerUid: "patient_1",
      patientUid: "patient_1",
      accessRecord: null,
    }),
    { allowed: true, role: "owner" },
  );

  // Verified doctor with approved access allowed
  assert.deepEqual(
    canViewPatientRecords({
      viewer: verifiedDoctor,
      viewerUid: "doc_1",
      patientUid: "patient_1",
      accessRecord: { status: RECORD_ACCESS_STATUS.APPROVED },
    }),
    { allowed: true, role: "doctor" },
  );

  // Pending, declined, revoked, or missing access denied
  for (const status of [
    RECORD_ACCESS_STATUS.PENDING,
    RECORD_ACCESS_STATUS.DECLINED,
    RECORD_ACCESS_STATUS.REVOKED,
    null,
  ]) {
    assert.equal(
      canViewPatientRecords({
        viewer: verifiedDoctor,
        viewerUid: "doc_1",
        patientUid: "patient_1",
        accessRecord: status ? { status } : null,
      }).code,
      "RECORD_ACCESS_REQUIRED",
    );
  }

  // Unverified doctor denied even if previously approved
  assert.equal(
    canViewPatientRecords({
      viewer: unverifiedDoctor,
      viewerUid: "doc_1",
      patientUid: "patient_1",
      accessRecord: { status: RECORD_ACCESS_STATUS.APPROVED },
    }).code,
    "VERIFIED_DOCTOR_REQUIRED",
  );
});

test("password and birthday validation helpers enforce expected rules", () => {
  assert.equal(isStrongPassword("n9yM2Xmb6C5iQLW"), true);
  assert.equal(isStrongPassword("Vitality1"), true);
  assert.equal(isStrongPassword("short1"), false);
  assert.equal(isStrongPassword("lettersonly"), false);
  assert.equal(isStrongPassword("12345678"), false);

  assert.equal(validateBirthday("1998-05-15"), null);
  assert.ok(validateBirthday(""));
  assert.ok(validateBirthday("2030-01-01"));
  assert.ok(validateBirthday("2020-01-01"));
  assert.ok(validateBirthday("2000-02-31"));
});
