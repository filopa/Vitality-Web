import { adminAuth, adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import { searchUsers } from "@/lib/server/user-search";

export async function GET(request) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 64) {
    return fail(400, "INVALID_QUERY", "Enter at least 2 characters to search.");
  }

  try {
    const matches = await searchUsers(query, { limit: 20 });
    const users = (
      await Promise.all(
        matches.map(async (match) => {
          const [profileSnapshot, authUser] = await Promise.all([
            adminRTDB.ref(`users/${match.uid}`).get(),
            adminAuth.getUser(match.uid).catch((authError) => {
              if (authError?.code === "auth/user-not-found") return null;
              throw authError;
            }),
          ]);
          if (!authUser) return null;
          const profile = profileSnapshot.val() ?? {};
          return {
            uid: match.uid,
            name: profile.name || profile.username || "Vitality member",
            username: profile.username || "",
            email: authUser.email || "",
            type: profile.type || "user",
            verified: profile.type === "doctor" && profile.verified === true,
            disabled: authUser.disabled,
            isAdmin: authUser.customClaims?.admin === true,
            createdAt: authUser.metadata.creationTime || null,
          };
        }),
      )
    ).filter(Boolean);

    return ok({ users });
  } catch (error) {
    console.error("GET /api/admin/users failed:", error);
    return fail(500, "SERVER_ERROR", "Could not search user accounts.");
  }
}
