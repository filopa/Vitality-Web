import { adminRTDB } from "@/lib/firebase-admin";
import { getPhoneE164, resolveCountryCode } from "@/lib/phone";
import {
  getMissingFields,
  normalizeProfile,
  toPublicProfile,
  validateProfile,
} from "@/lib/profile";
import { authenticate, fail, ok } from "@/lib/server/api";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";
import {
  getUser,
  isUsernameTaken,
  saveProfile,
  updateUserProfile,
} from "@/lib/server/users";
import { isValidName, validateBirthday } from "@/lib/validations";

function describe(user) {
  const missing = getMissingFields(user);
  return {
    profile: user ? toPublicProfile(user) : null,
    missing,
    profileComplete: missing.length === 0,
  };
}

function normalizeVitals(vitals) {
  const legacyBloodType = String(vitals.bloodType ?? "").toUpperCase();
  const legacyMatch = /^(A|B|AB|O)([+-])?$/.exec(legacyBloodType);
  const storedRh = String(vitals.bloodRh ?? "").toUpperCase();
  const bloodRh = legacyMatch?.[2]
    ? legacyMatch[2] === "+"
      ? "POS"
      : "NEG"
    : ["POS", "NEG"].includes(storedRh)
      ? storedRh
      : "POS";

  return {
    height: vitals.height ?? "",
    weight: vitals.weight ?? "",
    bloodType: legacyMatch?.[1] ?? legacyBloodType,
    bloodRh,
    ...(vitals.lastSynced ? { lastSynced: vitals.lastSynced } : {}),
  };
}

function validateVitals(vitals) {
  if (!vitals || typeof vitals !== "object" || Array.isArray(vitals)) {
    return "Vitals must be an object.";
  }
  if (
    Object.keys(vitals).some(
      (field) => !["height", "weight", "bloodType", "bloodRh"].includes(field),
    )
  ) {
    return "Vitals contain an unsupported field.";
  }

  const { height, weight } = vitals;
  if (
    typeof height !== "number" ||
    !Number.isFinite(height) ||
    height < 50 ||
    height > 250
  ) {
    return "Height must be between 50 and 250 cm.";
  }
  if (
    typeof weight !== "number" ||
    !Number.isFinite(weight) ||
    weight < 20 ||
    weight > 300
  ) {
    return "Weight must be between 20 and 300 kg.";
  }
  if (!["A", "B", "AB", "O"].includes(vitals.bloodType)) {
    return "Select a valid blood type.";
  }
  if (!["POS", "NEG"].includes(vitals.bloodRh)) {
    return "Select a valid Rh factor.";
  }
  return null;
}

function validateEmergencyContact(contact) {
  if (contact === null) return null;
  if (!contact || typeof contact !== "object" || Array.isArray(contact)) {
    return "Emergency contact must be an object.";
  }
  const limits = { name: 100, relationship: 60, phone: 40, notes: 500 };
  if (Object.keys(contact).some((field) => !Object.hasOwn(limits, field))) {
    return "Emergency contact contains an unsupported field.";
  }

  for (const [field, maxLength] of Object.entries(limits)) {
    if (
      contact[field] !== undefined &&
      (typeof contact[field] !== "string" || contact[field].length > maxLength)
    ) {
      return `Emergency contact ${field} is invalid.`;
    }
  }
  if (!contact.name?.trim() || !contact.phone?.trim()) {
    return "Emergency contact name and phone are required.";
  }
  return null;
}

function validatePrivacy(privacy) {
  if (!privacy || typeof privacy !== "object" || Array.isArray(privacy)) {
    return "Privacy settings must be an object.";
  }
  const allowed = new Set([
    "allowEmailPhoneSearch",
    "dmPermission",
    "callPermission",
  ]);
  for (const key of Object.keys(privacy)) {
    if (!allowed.has(key)) return `Unsupported privacy setting: ${key}.`;
  }
  if (
    privacy.allowEmailPhoneSearch !== undefined &&
    typeof privacy.allowEmailPhoneSearch !== "boolean"
  ) {
    return "Email/phone search setting must be a boolean.";
  }
  if (
    privacy.dmPermission !== undefined &&
    !["everyone", "following", "doctors"].includes(privacy.dmPermission)
  ) {
    return "Invalid direct message privacy setting.";
  }
  if (
    privacy.callPermission !== undefined &&
    !["everyone", "following", "doctors"].includes(privacy.callPermission)
  ) {
    return "Invalid call privacy setting.";
  }
  return null;
}

function validateHealthSummary(summary) {
  if (summary === null) return null;
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) {
    return "Health summary must be an object.";
  }
  const fields = ["allergies", "conditions", "medications"];
  for (const key of Object.keys(summary)) {
    if (!fields.includes(key)) return `Unsupported health field: ${key}.`;
    if (typeof summary[key] !== "string" || summary[key].length > 500) {
      return `Health summary ${key} must be 500 characters or fewer.`;
    }
  }
  return null;
}

export async function GET(request) {
  const { decoded, error } = await authenticate(request, {
    allowMissingProfile: true,
  });
  if (error) return error;

  const user = await getUser(decoded.uid);
  if (!user) return ok(describe(null));

  if (user.vitals) {
    user.vitals = normalizeVitals(user.vitals);
  } else {
    try {
      const legacyVitals = await adminRTDB
        .ref(`records/${decoded.uid}/vitals`)
        .get();
      if (legacyVitals.exists()) {
        const vitals = normalizeVitals(legacyVitals.val());
        const migration = await runRtdbTransaction(
          adminRTDB.ref(`users/${decoded.uid}/vitals`),
          (currentVitals) => currentVitals ?? vitals,
        );
        user.vitals = normalizeVitals(migration.snapshot.val());
      }
    } catch (migrationError) {
      console.error("Failed to migrate legacy user vitals:", migrationError);
      return fail(
        503,
        "VITALS_UNAVAILABLE",
        "We couldn't load your health measurements. Please try again.",
      );
    }
  }

  return ok(describe(user));
}

export async function PATCH(request) {
  const { decoded, error } = await authenticate(request, {
    allowMissingProfile: true,
  });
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

  const existingUser = await getUser(decoded.uid);
  const profileIncomplete =
    !existingUser || getMissingFields(existingUser).length > 0;

  // Handle initial onboarding completion from /complete-profile (only while incomplete)
  if (
    profileIncomplete &&
    (body.isInitialSetup || (body.terms === true && body.requestedType))
  ) {
    const storedUsername = String(existingUser?.username ?? "").trim();
    const profile = normalizeProfile({
      ...existingUser,
      ...body,
      username: storedUsername || body.username,
      requestedType: body.requestedType ?? existingUser?.requestedType ?? "",
    });
    const phoneE164 = getPhoneE164(profile.phone, profile.country);
    if (phoneE164) profile.phone = phoneE164;
    if (storedUsername) profile.username = storedUsername;
    const errors = validateProfile(profile);
    if (storedUsername) delete errors.username;
    if (body.terms !== true)
      errors.terms = "You must accept the terms and conditions.";
    if (Object.keys(errors).length > 0) {
      return fail(
        400,
        "VALIDATION_ERROR",
        "Please fix the highlighted fields.",
        {
          errors,
        },
      );
    }
    if (!["user", "doctor"].includes(profile.requestedType)) {
      return fail(400, "INVALID_REQUESTED_TYPE", "Invalid account type.");
    }
    if (
      !storedUsername &&
      (await isUsernameTaken(profile.username, decoded.uid))
    ) {
      return fail(409, "USERNAME_TAKEN", "This username is already taken.", {
        errors: { username: "This username is already taken." },
      });
    }

    return ok(describe(await saveProfile(decoded, profile)));
  }

  if (!existingUser) {
    return fail(404, "NOT_FOUND", "User profile not found.");
  }

  // Regular profile, vitals, privacy, and emergency contact updates.
  const errors = {};
  const allowedFields = new Set([
    "username",
    "name",
    "phone",
    "country",
    "gender",
    "birthday",
    "bio",
    "showFollowers",
    "vitals",
    "emergencyContact",
    "healthSummary",
    "privacy",
    "requestedType",
  ]);
  for (const field of Object.keys(body)) {
    if (!allowedFields.has(field)) {
      errors[field] = "This field cannot be updated here.";
    }
  }
  const stringFields = [
    "username",
    "name",
    "phone",
    "country",
    "gender",
    "birthday",
    "bio",
  ];
  for (const field of stringFields) {
    if (body[field] !== undefined && typeof body[field] !== "string") {
      errors[field] = "This field must be text.";
    }
  }

  // Username is locked once set on the account.
  if (
    body.username !== undefined &&
    existingUser.username &&
    String(body.username).trim().toLowerCase() !==
      String(existingUser.username).trim().toLowerCase()
  ) {
    errors.username = "Username cannot be changed.";
  }

  if (body.name !== undefined && !isValidName(String(body.name))) {
    errors.name = "Name must be between 2 and 50 characters.";
  }

  if (
    body.bio !== undefined &&
    typeof body.bio === "string" &&
    body.bio.length > 150
  ) {
    errors.bio = "Bio cannot exceed 150 characters.";
  }

  const resolvedCountry =
    body.country !== undefined
      ? resolveCountryCode(body.country)
      : resolveCountryCode(existingUser.country);
  if (body.country !== undefined && !resolvedCountry) {
    errors.country = "Select a valid country.";
  }

  const normalizedGender =
    body.gender !== undefined ? String(body.gender).trim().toLowerCase() : null;
  if (
    body.gender !== undefined &&
    !["male", "female"].includes(normalizedGender)
  ) {
    errors.gender = "Gender must be male or female.";
  }
  if (body.birthday !== undefined) {
    const birthdayError = validateBirthday(body.birthday);
    if (birthdayError) errors.birthday = birthdayError;
  }
  const normalizedPhone =
    body.phone !== undefined
      ? getPhoneE164(body.phone, resolvedCountry || existingUser.country)
      : null;
  if (body.phone !== undefined && !normalizedPhone) {
    errors.phone = "Enter a valid phone number.";
  }
  if (
    body.showFollowers !== undefined &&
    typeof body.showFollowers !== "boolean"
  ) {
    errors.showFollowers = "Follower visibility must be a boolean value.";
  }
  if (body.vitals !== undefined) {
    const vitalsError = validateVitals(body.vitals);
    if (vitalsError) errors.vitals = vitalsError;
  }
  if (body.emergencyContact !== undefined) {
    const contactError = validateEmergencyContact(body.emergencyContact);
    if (contactError) errors.emergencyContact = contactError;
  }
  if (body.privacy !== undefined) {
    const privacyError = validatePrivacy(body.privacy);
    if (privacyError) errors.privacy = privacyError;
  }
  if (body.healthSummary !== undefined) {
    const summaryError = validateHealthSummary(body.healthSummary);
    if (summaryError) errors.healthSummary = summaryError;
  }
  if (
    body.requestedType !== undefined &&
    !["user", "doctor"].includes(body.requestedType)
  ) {
    errors.requestedType = "Invalid account type request.";
  }

  if (Object.keys(errors).length > 0) {
    return fail(400, "VALIDATION_ERROR", "Validation failed.", { errors });
  }

  const allowedUpdates = Object.fromEntries(
    Object.entries(body).filter(
      ([field]) =>
        allowedFields.has(field) &&
        field !== "requestedType" &&
        field !== "username" &&
        field !== "privacy",
    ),
  );
  if (body.name !== undefined) allowedUpdates.name = body.name.trim();
  if (body.country !== undefined) allowedUpdates.country = resolvedCountry;
  if (body.gender !== undefined) allowedUpdates.gender = normalizedGender;
  if (body.phone !== undefined) allowedUpdates.phone = normalizedPhone;
  if (body.birthday !== undefined) allowedUpdates.birthday = body.birthday.trim();
  if (body.privacy !== undefined) {
    allowedUpdates.privacy = {
      ...(existingUser.privacy || {}),
      ...body.privacy,
    };
  }
  // Allow existing non-doctor members to opt in to submit a doctor verification application.
  // Admin approval is still strictly required before type becomes "doctor" and verified becomes true.
  if (body.requestedType === "doctor" && existingUser.type !== "doctor") {
    allowedUpdates.requestedType = "doctor";
  }

  const updatedUser = await updateUserProfile(decoded.uid, allowedUpdates);
  return ok(describe(updatedUser));
}
