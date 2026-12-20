"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

const SignupFlowContext = createContext(null);
const STORAGE_KEY = "vitality_pending_signup";

export function SignupFlowProvider({ children }) {
  const [pendingSignup, setPendingSignupState] = useState(null);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object" && parsed.email) {
          setPendingSignupState(parsed);
        }
      }
    } catch {
      // Ignore storage access errors in private mode
    }
  }, []);

  const setPendingSignup = useCallback((value) => {
    setPendingSignupState(value);
    try {
      if (value) {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      } else {
        window.sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  return (
    <SignupFlowContext.Provider value={{ pendingSignup, setPendingSignup }}>
      {children}
    </SignupFlowContext.Provider>
  );
}

export function useSignupFlow() {
  const context = useContext(SignupFlowContext);
  if (!context) {
    throw new Error("useSignupFlow must be used within SignupFlowProvider.");
  }
  return context;
}
