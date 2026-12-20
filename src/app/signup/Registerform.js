"use client";

import {
  AtSign,
  Lock,
  Mail,
  Mars,
  Stethoscope,
  User,
  UserRound,
  Venus,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getSafeRedirect } from "@/lib/client/redirect";
import { useGoogleSignIn } from "@/lib/client/use-google-sign-in";
import {
  formatLocalPhone,
  getPhoneE164,
  PHONE_VALIDATION_ERROR,
} from "@/lib/phone";
import {
  isStrongPassword,
  isValidUsername,
  PASSWORD_ERROR_MESSAGE,
  USERNAME_ERROR_MESSAGE,
  validateBirthday,
} from "@/lib/validations";
import { InputField } from "../_components/Inputfield";
import { CountryPhoneField } from "../_components/profile/CountryPhoneField";
import { BirthdayField } from "../_components/profile/ProfileFields";
import { useSignupFlow } from "./SignupFlowProvider";

// ─── Google Sign-in button ────────────────────────────────────────────────────

function GoogleButton({ loading, disabled, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-14 w-full items-center justify-center gap-3 rounded-full border border-border bg-surface font-semibold text-surface-foreground shadow-sm transition hover:bg-accent focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
      {loading ? "Connecting with Google…" : "Continue with Google"}
    </button>
  );
}

// ─── Divider ──────────────────────────────────────────────────────────────────

function OrDivider() {
  return (
    <div className="flex items-center gap-3">
      <span className="h-px flex-1 bg-border" />
      <span className="text-xs font-medium uppercase tracking-widest text-muted">
        or
      </span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

// ─── Main form ────────────────────────────────────────────────────────────────

export function RegisterForm() {
  const router = useRouter();
  const { setPendingSignup } = useSignupFlow();
  const [gender, setGender] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [type, setType] = useState("user");
  const [birthday, setBirthday] = useState("");
  const [country, setCountry] = useState("");
  const [phone, setPhone] = useState("");
  const [nameValue, setNameValue] = useState("");
  const [emailValue, setEmailValue] = useState("");
  const [passwordValue, setPasswordValue] = useState("");
  const [confirmPasswordValue, setConfirmPasswordValue] = useState("");
  const [username, setUsername] = useState("");
  const [usernameStatus, setUsernameStatus] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [checkingUsername, setCheckingUsername] = useState(false);
  const usernameRequestRef = useRef(0);
  const nameRef = useRef("");
  const birthdayRef = useRef("");
  nameRef.current = nameValue;
  birthdayRef.current = birthday;
  const searchParams = useSearchParams();
  const redirectPath = getSafeRedirect(searchParams.get("redirect"));
  const {
    handleGoogle,
    googleLoading,
    googleDisabled,
  } = useGoogleSignIn({ redirectPath, setError: setServerError });

  function handleCountryChange(nextCountry) {
    const formattedPhone = formatLocalPhone(phone, nextCountry);
    setCountry(nextCountry);
    setPhone(formattedPhone);
    setFieldErrors((previous) => ({
      ...previous,
      country: undefined,
      phone:
        formattedPhone && !getPhoneE164(formattedPhone, nextCountry)
          ? PHONE_VALIDATION_ERROR
          : undefined,
    }));
  }

  function handlePhoneChange(nextPhone) {
    setPhone(nextPhone);
    if (!nextPhone || getPhoneE164(nextPhone, country)) {
      setFieldErrors((previous) => ({ ...previous, phone: undefined }));
    }
  }

  useEffect(() => {
    const value = username.trim().toLowerCase();

    if (!value) {
      usernameRequestRef.current++;
      setUsernameStatus(null);
      setSuggestions([]);
      setCheckingUsername(false);
      return;
    }

    if (!isValidUsername(value)) {
      usernameRequestRef.current++;
      setUsernameStatus(null);
      setSuggestions([]);
      setCheckingUsername(false);
      setFieldErrors((prev) => ({ ...prev, username: USERNAME_ERROR_MESSAGE }));
      return;
    }

    setFieldErrors((prev) => ({ ...prev, username: undefined }));
    setUsernameStatus(null);
    setSuggestions([]);
    setCheckingUsername(true);

    const requestId = ++usernameRequestRef.current;

    const timeout = setTimeout(async () => {
      try {
        const response = await fetch("/api/auth/username", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            username: value,
            name: nameRef.current,
            birthDate: birthdayRef.current,
          }),
        });

        const result = await response.json();

        // Ignore outdated responses
        if (requestId !== usernameRequestRef.current) return;

        if (!response.ok) {
          throw new Error(result.error || "Unable to check username");
        }

        setUsernameStatus(result.available);
        setSuggestions(result.suggestions || []);
      } catch (error) {
        if (requestId !== usernameRequestRef.current) return;

        setUsernameStatus("error");
        console.error("Username check failed:", error);
      } finally {
        if (requestId === usernameRequestRef.current) {
          setCheckingUsername(false);
        }
      }
    }, 500);

    return () => clearTimeout(timeout);
  }, [username]);

  async function handleSubmit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);

    const errs = {};
    const name = (data.get("name") ?? nameValue).trim();
    const submittedUsername = (data.get("username") ?? username).trim();
    const email = (data.get("email") ?? emailValue).trim();
    const password = String(data.get("password") ?? passwordValue);
    const confirmPassword = String(
      data.get("confirmPassword") ?? confirmPasswordValue,
    );
    const submittedBirthday = String(data.get("birthday") ?? birthday).trim();
    const terms = data.get("terms");

    if (!isValidUsername(submittedUsername.toLowerCase())) {
      errs.username = USERNAME_ERROR_MESSAGE;
    } else if (checkingUsername) {
      errs.username = "Please wait while we check your username.";
    } else if (usernameStatus !== true) {
      errs.username =
        usernameStatus === false
          ? "This username is already taken."
          : "Please enter an available username.";
    }

    if (name.length < 2 || name.length > 50)
      errs.name = "Name must be 2–50 characters.";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      errs.email = "Enter a valid email address.";

    if (!isStrongPassword(password)) errs.password = PASSWORD_ERROR_MESSAGE;

    if (password !== confirmPassword)
      errs.confirmPassword = "Passwords do not match.";

    if (!gender) errs.gender = "Please select your gender.";
    const birthdayError = validateBirthday(submittedBirthday);
    if (birthdayError) errs.birthday = birthdayError;
    if (!terms) errs.terms = "You must accept the terms and conditions.";
    const phoneE164 = phone ? getPhoneE164(phone, country) : "";
    if (phone && !country) errs.country = "Select a country for your phone number.";
    if (phone && country && !phoneE164) errs.phone = PHONE_VALIDATION_ERROR;

    setFieldErrors(errs);
    setServerError("");
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const payload = {
        name,
        username: submittedUsername.toLowerCase(),
        email: email.toLowerCase(),
        phone: phoneE164,
        country,
        gender,
        requestedType: type,
        birthday: submittedBirthday,
        password,
      };

      const verificationResponse = await fetch("/api/auth/signup/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: payload.email }),
      });
      const verificationResult = await verificationResponse.json();
      if (!verificationResponse.ok || !verificationResult.success) {
        if (verificationResult.code === "EMAIL_EXISTS") {
          setFieldErrors((p) => ({
            ...p,
            email: "This email is already registered.",
          }));
        } else {
          setServerError(
            verificationResult.message ??
              "We couldn't send the verification code. Please try again.",
          );
        }
        return;
      }

      setPendingSignup(payload);
      router.push("/signup/check-code");
      return;
    } catch {
      setServerError(
        "Network error. Please check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }
  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-6">
      {/* Main normal signup form */}
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        {serverError && (
          <p
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400"
          >
            {serverError}
          </p>
        )}

        <div className="flex flex-col gap-4">

          {/* Type */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase leading-4 tracking-[0.05em] text-muted">
              Account setup
            </span>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setType("user")}
                aria-pressed={type === "user"}
                className={`flex items-center justify-center gap-2 rounded-lg border p-3 transition ${type === "user"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted hover:border-primary"
                  }`}
              >
                <UserRound className="h-5 w-5" />
                <span>Member</span>
              </button>

              <button
                type="button"
                onClick={() => setType("doctor")}
                aria-pressed={type === "doctor"}
                className={`flex items-center justify-center gap-2 rounded-lg border p-3 transition ${type === "doctor"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted hover:border-primary"
                  }`}
              >
                <Stethoscope className="h-5 w-5" />
                <span>Request verification</span>
              </button>
            </div>

            <input type="hidden" name="type" value={type} />

            {type === "doctor" && (
              <p className="text-xs leading-5 text-muted">
                Every account starts as a member. To receive a professional
                verification badge, submit your license and identity documents
                from your profile for administrator review.
              </p>
            )}

            {fieldErrors.type && (
              <p role="alert" className="text-sm text-red-500">
                {fieldErrors.type}
              </p>
            )}
          </div>



          {/* Username */}
          <InputField
            label="Username"
            name="username"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setFieldErrors((prev) => ({ ...prev, username: undefined }));
            }}
            icon={<AtSign className="h-5 w-5" />}
            placeholder="Choose a username"
            autoComplete="username"
            required
            error={fieldErrors.username}
          />

          <div className="-mt-2 text-sm">
            {checkingUsername && (
              <p className="text-muted">Checking username availability...</p>
            )}

            {!checkingUsername && usernameStatus === true && (
              <p className="text-green-600 dark:text-green-400">
                ✓ Username is available
              </p>
            )}

            {!checkingUsername && usernameStatus === false && (
              <div>
                <p className="text-red-500">✕ Username is already taken.</p>

                {suggestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {suggestions.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setUsername(item)}
                        className="rounded-full border border-border bg-surface px-3 py-1 text-foreground transition hover:bg-accent"
                      >
                        @{item}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {usernameStatus === "error" && (
              <p className="text-red-500">
                Unable to verify username. Please try again.
              </p>
            )}
          </div>
          {/* Name */}
          <InputField
            label="Name"
            name="name"
            value={nameValue}
            onChange={(e) => {
              setNameValue(e.target.value);
              setFieldErrors((prev) => ({ ...prev, name: undefined }));
            }}
            icon={<User className="h-5 w-5" />}
            placeholder="Enter your name"
            autoComplete="name"
            required
            error={fieldErrors.name}
          />
          {/* Email */}
          <InputField
            label="Email address"
            name="email"
            type="email"
            value={emailValue}
            onChange={(e) => {
              setEmailValue(e.target.value);
              setFieldErrors((prev) => ({ ...prev, email: undefined }));
            }}
            icon={<Mail className="h-5 w-5" />}
            placeholder="Enter your email"
            autoComplete="email"
            required
            error={fieldErrors.email}
          />

          <CountryPhoneField
            idPrefix="signup"
            country={country}
            phone={phone}
            onCountryChange={handleCountryChange}
            onPhoneChange={handlePhoneChange}
            countryError={fieldErrors.country}
            phoneError={fieldErrors.phone}
          />

          {/* Gender */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase leading-4 tracking-[0.05em] text-muted">
              Gender
            </span>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setGender("male");
                  setFieldErrors((prev) => ({ ...prev, gender: undefined }));
                }}
                aria-pressed={gender === "male"}
                className={`flex items-center justify-center gap-2 rounded-lg border p-3 transition ${gender === "male"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted hover:border-primary"
                  }`}
              >
                <Mars className="h-5 w-5" />
                <span>Male</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setGender("female");
                  setFieldErrors((prev) => ({ ...prev, gender: undefined }));
                }}
                aria-pressed={gender === "female"}
                className={`flex items-center justify-center gap-2 rounded-lg border p-3 transition ${gender === "female"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted hover:border-primary"
                  }`}
              >
                <Venus className="h-5 w-5" />
                <span>Female</span>
              </button>
            </div>

            <input type="hidden" name="gender" value={gender} />

            {fieldErrors.gender && (
              <p role="alert" className="text-sm text-red-500">
                {fieldErrors.gender}
              </p>
            )}
          </div>

          {/* Birthday */}
          <BirthdayField
            value={birthday}
            onChange={(e) => {
              setBirthday(e.target.value);
              setFieldErrors((prev) => ({ ...prev, birthday: undefined }));
            }}
            error={fieldErrors.birthday}
          />

          <div className="flex flex-col gap-1.5">
            <InputField
              label="Password"
              name="password"
              type="password"
              value={passwordValue}
              onChange={(e) => {
                const next = e.target.value;
                setPasswordValue(next);
                setFieldErrors((prev) => ({
                  ...prev,
                  password:
                    prev.password && isStrongPassword(next)
                      ? undefined
                      : prev.password,
                  confirmPassword:
                    prev.confirmPassword && next === confirmPasswordValue
                      ? undefined
                      : prev.confirmPassword,
                }));
              }}
              revealable
              icon={<Lock className="h-5 w-5" />}
              placeholder="Create a strong password"
              autoComplete="new-password"
              minLength={8}
              required
              error={fieldErrors.password}
            />
            <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-muted">
              <li
                className={
                  passwordValue.length >= 8 ? "text-green-600" : undefined
                }
              >
                {passwordValue.length >= 8 ? "✓" : "•"} 8+ characters
              </li>
              <li
                className={
                  /[A-Za-z]/.test(passwordValue) ? "text-green-600" : undefined
                }
              >
                {/[A-Za-z]/.test(passwordValue) ? "✓" : "•"} A letter
              </li>
              <li
                className={
                  /[0-9]/.test(passwordValue) ? "text-green-600" : undefined
                }
              >
                {/[0-9]/.test(passwordValue) ? "✓" : "•"} A number
              </li>
            </ul>
          </div>

          <InputField
            label="Confirm password"
            name="confirmPassword"
            type="password"
            value={confirmPasswordValue}
            onChange={(e) => {
              const next = e.target.value;
              setConfirmPasswordValue(next);
              if (fieldErrors.confirmPassword && next === passwordValue) {
                setFieldErrors((prev) => ({
                  ...prev,
                  confirmPassword: undefined,
                }));
              }
            }}
            revealable
            icon={<Lock className="h-5 w-5" />}
            placeholder="Re-enter your password"
            autoComplete="new-password"
            required
            error={fieldErrors.confirmPassword}
          />

          {/* Terms */}
          <div className="flex flex-col gap-1">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                name="terms"
                value="accepted"
                onChange={() =>
                  setFieldErrors((prev) => ({ ...prev, terms: undefined }))
                }
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-primary"
              />
              <span className="text-sm leading-5 text-muted">
                I agree to the{" "}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-primary hover:underline"
                >
                  Terms of Service
                </a>{" "}
                and{" "}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-primary hover:underline"
                >
                  Privacy Policy
                </a>
                .
              </span>
            </label>

            {fieldErrors.terms && (
              <p role="alert" className="text-sm text-red-500">
                {fieldErrors.terms}
              </p>
            )}
          </div>
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={submitting}
          className="h-14 w-full rounded-full bg-primary font-button text-xl font-semibold text-primary-foreground shadow-sm transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "Creating account…" : "Sign up"}
        </button>
      </form>

      {/* Google button BELOW the normal signup */}
      <div className="flex flex-col gap-6">
        <OrDivider />
        <GoogleButton
          loading={googleLoading}
          disabled={googleDisabled}
          onClick={handleGoogle}
        />
      </div>
    </div>
  );
}
