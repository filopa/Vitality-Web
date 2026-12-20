import { adminAuth, adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";
import { deleteUserData } from "@/lib/server/users";

export async function DELETE(request) {
  const { decoded, error } = await authenticate(request, {
    allowMissingProfile: true,
  });
  if (error) return error;

  const lockApplicationId = `account-deletion:${decoded.uid}`;
  const lockRef = adminRTDB.ref(`doctorApplicationLocks/${decoded.uid}`);
  let lockResult;
  try {
    lockResult = await runRtdbTransaction(lockRef, (lock) => {
      if (lock && Number(lock.expiresAt) > Date.now()) return;
      return {
        applicationId: lockApplicationId,
        expiresAt: Date.now() + 60 * 60 * 1000,
      };
    });
  } catch (err) {
    console.error("Account deletion lock failed:", err);
    return fail(
      503,
      "DELETE_UNAVAILABLE",
      "We couldn't safely start account deletion. Please try again.",
    );
  }
  if (!lockResult.committed) {
    return fail(
      409,
      "APPLICATION_SUBMISSION_IN_PROGRESS",
      "Wait for the doctor application submission to finish, then try again.",
    );
  }

  try {
    // Data first, auth account last: if this fails halfway, the user can simply retry.
    await deleteUserData(decoded.uid);
    await adminAuth.deleteUser(decoded.uid);
    return ok({ deleted: true });
  } catch (err) {
    console.error("Delete account failed:", err);
    return fail(
      500,
      "DELETE_FAILED",
      "We couldn't delete your account. Please try again.",
    );
  } finally {
    try {
      await runRtdbTransaction(lockRef, (lock) =>
        lock?.applicationId === lockApplicationId ? null : undefined,
      );
    } catch (err) {
      console.error("Account deletion lock cleanup failed:", err);
    }
  }
}
