// ─── Shared validation helpers ───────────────────────────────────────────────
// Used by route handlers so rules stay in one place.

/** Standard email format, case-insensitive */
export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.toLowerCase());
}

/**
 * Password strength:
 *  – 8+ characters
 *  – at least one letter
 *  – at least one digit
 */
export function isStrongPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    /[A-Za-z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

export const PASSWORD_ERROR_MESSAGE =
  "Password must be at least 8 characters and include a letter and a number.";

/**
 * Validates a YYYY-MM-DD birthday string and enforces minimum age (default 18).
 * Returns an error message string, or null if valid.
 */
export function validateBirthday(birthday, { minAge = 18 } = {}) {
  const value = typeof birthday === "string" ? birthday.trim() : "";
  if (!value) return "Please select your birthday.";

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "Enter a valid birthday.";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return "Enter a valid calendar date.";
  }

  const today = new Date();
  const minYear = today.getFullYear() - 120;
  if (year < minYear) return "Enter a valid birth year.";

  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age--;
  }
  if (age < 0) return "Birthday cannot be in the future.";
  if (age < minAge) return `You must be at least ${minAge} years old.`;

  return null;
}

/** Name: 2–50 non-empty characters */
export function isValidName(name) {
  const t = name.trim();
  return t.length >= 2 && t.length <= 50;
}

/**
 * Username:
 *  – 3–20 characters, starting with an English letter
 *  – English letters, digits, and underscores only
 */
export function isValidUsername(username) {
  return (
    typeof username === "string" &&
    /^[a-z][a-z0-9_]{2,19}$/.test(username.toLowerCase())
  );
}

export const USERNAME_ERROR_MESSAGE =
  "Username must be 3-20 characters, start with an English letter, and contain only English letters, numbers, and underscores.";

/**
 * Map a Firebase Auth error code to the API contract error shape.
 * Returns { status, code, message }.
 */
export function mapFirebaseAuthError(firebaseCode) {
  switch (firebaseCode) {
    case "auth/email-already-in-use":
      return {
        status: 409,
        code: "EMAIL_EXISTS",
        message: "Email is already in use.",
      };
    case "auth/weak-password":
      return {
        status: 400,
        code: "WEAK_PASSWORD",
        message: "Password is too weak.",
      };
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return {
        status: 401,
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password.",
      };
    case "auth/too-many-requests":
      return {
        status: 429,
        code: "TOO_MANY_REQUESTS",
        message: "Too many failed attempts. Please try again later.",
      };
    case "auth/user-disabled":
      return {
        status: 403,
        code: "USER_DISABLED",
        message: "This account has been disabled.",
      };
    case "auth/invalid-id-token":
    case "auth/id-token-expired":
      return {
        status: 401,
        code: "INVALID_TOKEN",
        message: "Authentication token is invalid or expired.",
      };
    default:
      return {
        status: 500,
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      };
  }
}
