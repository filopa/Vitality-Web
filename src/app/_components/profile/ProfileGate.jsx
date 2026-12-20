"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useApp } from "@/lib/AppProvider";
import { getSafeRedirect } from "@/lib/client/redirect";
import { getMissingFields } from "@/lib/profile";

// Pages that never force the "complete your profile" step or login.
const EXEMPT_PATHS = [
  "/",
  "/login",
  "/signup",
  "/register",
  "/forgot-password",
  "/terms",
  "/privacy",
  "/complete-profile",
  "/doctors",
  "/posts",
];

const isExempt = (pathname) =>
  EXEMPT_PATHS.some((p) =>
    p === "/"
      ? pathname === "/"
      : pathname === p || pathname.startsWith(`${p}/`),
  );

const isPublicProfile = (pathname) =>
  /^\/profile\/[^/]+$/.test(pathname) && pathname !== "/profile/edit";

/**
 * Renders nothing. Mount once in the root layout:
 * when a signed-in user opens a protected page with an incomplete profile, send them to /complete-profile.
 */
export default function ProfileGate() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, userData, profileError, loading } = useApp();

  useEffect(() => {
    if (user && ["/login", "/signup", "/register"].includes(pathname)) {
      if (loading || profileError || !userData) return;
      router.replace(
        getMissingFields(userData).length
          ? "/complete-profile"
          : getSafeRedirect(
              new URLSearchParams(window.location.search).get("redirect"),
            ),
      );
      return;
    }
    if (isExempt(pathname) || isPublicProfile(pathname) || loading) return;
    if (!user) {
      const fullPath = `${pathname}${window.location.search || ""}`;
      const redirectParam =
        fullPath && fullPath !== "/home"
          ? `?redirect=${encodeURIComponent(fullPath)}`
          : "";
      router.replace(`/login${redirectParam}`);
      return;
    }
    if (profileError) return;

    if (userData && getMissingFields(userData).length === 0) {
      return;
    }

    router.replace("/complete-profile");
  }, [pathname, router, user, userData, profileError, loading]);

  return null;
}
