export const MAX_DOCTOR_DOCUMENT_SIZE = 10 * 1024 * 1024;

export const DOCTOR_DOCUMENT_TYPES = {
  license: { allowsPdf: true },
  identity: { allowsPdf: true },
  selfie: { allowsPdf: false },
};

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function isValidDoctorApplicationId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

export function isValidDoctorDocumentType(value) {
  return (
    typeof value === "string" && Object.hasOwn(DOCTOR_DOCUMENT_TYPES, value)
  );
}

export function isAllowedDoctorDocumentContentType(type, contentType) {
  return (
    IMAGE_TYPES.includes(contentType) ||
    (DOCTOR_DOCUMENT_TYPES[type]?.allowsPdf === true &&
      contentType === "application/pdf")
  );
}

export function doctorDocumentObjectKey(uid, applicationId, type) {
  return `doctor-verification/${uid}/${applicationId}/${type}`;
}

export function doctorDocumentUploadObjectKey(uid, applicationId, type) {
  return `doctor-verification-staging/${uid}/${applicationId}/${type}`;
}
