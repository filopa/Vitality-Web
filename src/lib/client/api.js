import { auth, ensureFirebaseAuthPersistence } from "@/lib/firebase";

export async function authedFetch(url, options = {}) {
  if (typeof window === "undefined") {
    throw new Error(
      "Authenticated requests are only available in the browser.",
    );
  }

  const requestUrl = new URL(url, window.location.href);
  if (requestUrl.origin !== window.location.origin) {
    throw new Error("Authenticated requests must target this application.");
  }

  await ensureFirebaseAuthPersistence();
  await auth.authStateReady();

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in to continue.");
  }
  const idToken = await currentUser.getIdToken();
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers = new Headers(options.headers);

  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (idToken) headers.set("Authorization", `Bearer ${idToken}`);

  const requestOptions = {
    ...options,
    credentials: "omit",
    headers,
  };
  let response = await fetch(requestUrl, requestOptions);

  if (
    response.status === 403 &&
    requestUrl.pathname.startsWith("/api/admin/")
  ) {
    let responseBody;
    try {
      responseBody = await response.clone().json();
    } catch {
      responseBody = null;
    }

    if (responseBody?.code === "ADMIN_REQUIRED") {
      const refreshedToken = await currentUser.getIdToken(true);
      if (refreshedToken !== idToken) {
        headers.set("Authorization", `Bearer ${refreshedToken}`);
        response = await fetch(requestUrl, requestOptions);
      }
    }
  }

  if (response.status === 401) {
    try {
      const refreshedToken = await currentUser.getIdToken(true);
      if (refreshedToken && refreshedToken !== idToken) {
        headers.set("Authorization", `Bearer ${refreshedToken}`);
        response = await fetch(requestUrl, requestOptions);
      }
    } catch {
      // Fall through to reject event below.
    }
  }

  if (response.status === 401 && typeof window !== "undefined") {
    window.dispatchEvent(new Event("vitality:auth-token-rejected"));
  }

  return response;
}
