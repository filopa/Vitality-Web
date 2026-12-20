import { parsePhoneNumberFromString } from "libphonenumber-js";
import { adminRTDB } from "@/lib/firebase-admin";

/*
 Realtime Database supports indexed prefix and exact lookups, not contains queries.
 Search-only fields keep the original profile name and private contact data intact.
 Names and usernames use prefix matching; email and phone require exact matches.
*/

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_CHARS = /^\+?[\d\s().-]+$/;
const USERNAME = /^[a-z0-9_]{2,30}$/;
const LEGACY_SEARCH_FIELDS = {
  searchName: "name",
  searchUsername: "username",
  searchEmail: "email",
};

export function isSearchIndexError(error) {
  return (
    typeof error?.message === "string" &&
    error.message.includes('Index not defined, add ".indexOn":')
  );
}

/** Lowercase, no accents/diacritics, Arabic letter variants unified (أ إ آ → ا, ى → ي, ة → ه). */
export function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Spread the result into every write to users/{uid} (signup, google-signin, profile update). */
export function buildSearchFields({ name, username, email, phone } = {}) {
  const parsedPhone =
    typeof phone === "string" ? parsePhoneNumberFromString(phone) : null;
  const phoneDigits = parsedPhone?.isValid()
    ? parsedPhone.number.replace(/\D/g, "")
    : String(phone ?? "").replace(/\D/g, "");
  return {
    searchName: normalizeText(name),
    searchUsername: String(username ?? "")
      .trim()
      .toLowerCase(),
    searchEmail: String(email ?? "")
      .trim()
      .toLowerCase(),
    searchPhone: phoneDigits.length >= 7 ? phoneDigits : "",
  };
}

/** Turns what the person typed into the queries we will run. */
function planQuery(raw) {
  const q = raw.trim();
  const lookups = [];

  if (EMAIL.test(q)) {
    lookups.push({ field: "searchEmail", equal: q.toLowerCase(), by: "email" });
    lookups.push({ field: "email", equal: q.toLowerCase(), by: "email" });
  }

  if (PHONE_CHARS.test(q)) {
    const digits = q.replace(/\D/g, "");
    if (digits.length >= 7) {
      lookups.push({ field: "searchPhone", equal: digits, by: "phone" });
      const parsedPhone = parsePhoneNumberFromString(q);
      if (parsedPhone?.isValid()) {
        lookups.push({
          field: "phone",
          equal: parsedPhone.number,
          by: "phone",
        });
      }
    }
  }

  const handle = q.replace(/^@/, "").toLowerCase();
  if (USERNAME.test(handle)) {
    lookups.push({ field: "searchUsername", prefix: handle, by: "username" });
    lookups.push({ field: "username", prefix: handle, by: "username" });
  }

  const name = normalizeText(q.replace(/^@/, ""));
  if (name.length >= 2 && !/\d/.test(name)) {
    lookups.push({ field: "searchName", prefix: name, by: "name" });

    const rawName = q.replace(/^@/, "").trim();
    const legacyPrefixes = new Set([
      rawName,
      rawName.toLowerCase(),
      rawName.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase()),
      rawName.toUpperCase(),
    ]);
    for (const prefix of legacyPrefixes) {
      if (prefix) lookups.push({ field: "name", prefix, by: "name" });
    }
  }

  return lookups;
}

async function runLookup({ field, equal, prefix }, limit) {
  let query = adminRTDB.ref("users").orderByChild(field);
  query =
    equal !== undefined
      ? query.equalTo(equal)
      : query.startAt(prefix).endAt(`${prefix}\uf8ff`);

  let snap;
  try {
    snap = await query.limitToFirst(limit).get();
  } catch (error) {
    const fallbackField = LEGACY_SEARCH_FIELDS[field];
    const missingIndex =
      typeof error?.message === "string" &&
      error.message.includes(`Index not defined, add ".indexOn": "${field}"`);
    if (!fallbackField || !missingIndex) throw error;
    return runLookup({ field: fallbackField, equal, prefix }, limit);
  }
  const rows = [];
  snap.forEach((child) => {
    rows.push([child.key, child.val()]);
  });
  return rows;
}

function rankOf(lookup, user) {
  if (lookup.by === "username")
    return String(user.searchUsername ?? user.username ?? "").toLowerCase() ===
      lookup.prefix
      ? 0
      : 1;
  if (lookup.by === "name") return 2;
  return 0; // exact email / phone match
}

/** Only what the UI needs. Email and phone are never returned. */
function toPublicUser(uid, user, matchedBy) {
  return {
    uid,
    name: user.name ?? "",
    username: user.username ?? "",
    photoURL:
      user.urlProfile ||
      user.photoURL ||
      user.avatarURL ||
      user.urlAvatar ||
      "",
    type: user.type ?? null,
    verified: Boolean(user.verified),
    specialty: user.specialty || user.specialization || "",
    matchedBy,
  };
}

export async function searchUsers(
  rawQuery,
  { limit = DEFAULT_LIMIT, excludeUid, roleFilter = null } = {},
) {
  const max = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const lookups = planQuery(String(rawQuery ?? ""));
  if (lookups.length === 0) return [];

  // +1 so removing the caller from the results still leaves `max` rows
  const batches = await Promise.all(
    lookups.map((lookup) => runLookup(lookup, max + 1)),
  );

  const best = new Map(); // uid → best match
  lookups.forEach((lookup, i) => {
    for (const [uid, user] of batches[i]) {
      if (!user || uid === excludeUid) continue;
      if (user.active === false) continue;
      // Protect patient privacy: email & phone reverse lookup requires explicit user opt-in.
      if (
        (lookup.by === "email" || lookup.by === "phone") &&
        user.privacy?.allowEmailPhoneSearch !== true
      ) {
        continue;
      }
      if (roleFilter === "doctor" && !(user.type === "doctor" && user.verified === true)) {
        continue;
      }
      if (roleFilter === "user" && user.type === "doctor" && user.verified === true) {
        continue;
      }
      const rank = rankOf(lookup, user);
      const previous = best.get(uid);
      if (!previous || rank < previous.rank)
        best.set(uid, { uid, user, by: lookup.by, rank });
    }
  });

  return [...best.values()]
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        String(a.user.name ?? "").localeCompare(String(b.user.name ?? "")),
    )
    .slice(0, max)
    .map(({ uid, user, by }) => toPublicUser(uid, user, by));
}
