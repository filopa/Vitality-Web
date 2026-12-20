"use client";

import {
  GoogleAuthProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { auth, ensureFirebaseAuthPersistence } from "@/lib/firebase";

const GOOGLE_SIGN_IN_ERROR = "Google sign-in failed. Please try again.";

function isDismissal(error) {
  return [
    "auth/popup-closed-by-user",
    "auth/cancelled-popup-request",
    "auth/redirect-cancelled-by-user",
  ].includes(error?.code);
}

function getErrorMessage(error) {
  if (error?.code === "auth/popup-blocked") {
    return "Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.";
  }

  return error?.code
    ? GOOGLE_SIGN_IN_ERROR
    : error?.message || GOOGLE_SIGN_IN_ERROR;
}

function isAppleMobileBrowser() {
  if (typeof navigator === "undefined") return false;
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function useGoogleSignIn({ redirectPath, setError }) {
  const router = useRouter();
  const { loading: authInitializing, refreshUserData } = useApp();
  const [googleLoading, setGoogleLoading] = useState(false);
  const redirectResultPromise = useRef(null);

  const completeSignIn = useCallback(async () => {
    const response = await authedFetch("/api/auth/google-signin", {
      method: "POST",
    });
    let result;
    try {
      result = await response.json();
    } catch (error) {
      console.error("Google sign-in API returned invalid JSON:", {
        status: response.status,
        error,
      });
      throw new Error(
        `Google sign-in service returned an invalid response (HTTP ${response.status}).`,
      );
    }

    if (!response.ok || !result.success) {
      throw new Error(result.message || GOOGLE_SIGN_IN_ERROR);
    }

    await refreshUserData();
    router.push(result.data?.isNew ? "/home" : redirectPath);
    router.refresh();
  }, [redirectPath, refreshUserData, router]);

  useEffect(() => {
    let active = true;

    if (!redirectResultPromise.current) {
      redirectResultPromise.current = (async () => {
        await ensureFirebaseAuthPersistence();
        return getRedirectResult(auth);
      })();
    }

    redirectResultPromise.current
      .then((result) => {
        if (result && active) return completeSignIn();
      })
      .catch((error) => {
        if (!active || isDismissal(error)) return;

        console.error("Google redirect sign-in failed:", error);
        setError(getErrorMessage(error));
      });

    return () => {
      active = false;
    };
  }, [completeSignIn, setError]);

  const handleGoogle = useCallback(async () => {
    setGoogleLoading(true);
    setError("");

    const provider = new GoogleAuthProvider();

    if (isAppleMobileBrowser()) {
      try {
        await ensureFirebaseAuthPersistence();
        await signInWithRedirect(auth, provider);
      } catch (error) {
        if (!isDismissal(error)) {
          console.error("Google iOS redirect sign-in failed:", error);
          setError(getErrorMessage(error));
        }
      } finally {
        setGoogleLoading(false);
      }
      return;
    }

    try {
      await signInWithPopup(auth, provider);
      await completeSignIn();
    } catch (error) {
      if (error?.code === "auth/popup-blocked") {
        try {
          await ensureFirebaseAuthPersistence();
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectError) {
          if (!isDismissal(redirectError)) {
            console.error("Google sign-in redirect failed:", redirectError);
            setError(getErrorMessage(redirectError));
          }
          return;
        }
      }

      if (!isDismissal(error)) {
        console.error("Google sign-in failed:", error);
        setError(getErrorMessage(error));
      }
    } finally {
      setGoogleLoading(false);
    }
  }, [completeSignIn, setError]);

  return {
    handleGoogle,
    googleLoading,
    googleDisabled: googleLoading || authInitializing,
  };
}
