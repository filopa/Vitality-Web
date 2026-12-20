"use client";

import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  FileText,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useEffect, useState } from "react";
import { authedFetch } from "@/lib/client/api";
import { putToB2 } from "@/lib/client/upload";
import { auth } from "@/lib/firebase";
import { MEDICAL_SPECIALTIES } from "@/lib/medical-specialties";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const DOCUMENTS = [
  { key: "license", label: "Medical practice license", acceptsPdf: true },
  { key: "identity", label: "ID card or passport", acceptsPdf: true },
  {
    key: "selfie",
    label: "Selfie holding your ID or passport",
    acceptsPdf: false,
  },
];

function getContentType(file, acceptsPdf) {
  const knownTypes = ["image/jpeg", "image/png", "image/webp"];
  if (acceptsPdf) knownTypes.push("application/pdf");
  if (knownTypes.includes(file.type.toLowerCase()))
    return file.type.toLowerCase();

  const extension = file.name.split(".").pop()?.toLowerCase();
  const extensionTypes = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    pdf: "application/pdf",
  };
  const fallback = extensionTypes[extension];
  return fallback && knownTypes.includes(fallback) ? fallback : "";
}

async function uploadDocument(
  applicationId,
  documentType,
  file,
  contentType,
  onProgress,
) {
  const response = await authedFetch(
    "/api/auth/doctor-application/upload-url",
    {
      method: "POST",
      body: JSON.stringify({
        applicationId,
        documentType,
        contentType,
        size: file.size,
      }),
    },
  );
  const json = await response.json();
  if (!response.ok || !json.success) {
    throw new Error(json.message || "Could not prepare document upload.");
  }

  try {
    await putToB2({
      uploadUrl: json.data.uploadUrl,
      headers: json.data.headers,
      file,
      onProgress: (percent) => onProgress(percent / 100),
    });
  } catch (error) {
    if (error.message === "Network error during upload. Please try again.") {
      throw new Error(
        "The upload could not reach storage. Please check your connection and try again.",
      );
    }
    throw error;
  }
  return { key: json.data.key, fileName: file.name };
}

export default function DoctorApplication() {
  const [application, setApplication] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [values, setValues] = useState({
    specialty: "",
    licenseNumber: "",
    licenseIssuer: "",
    licenseYear: "",
  });
  const [files, setFiles] = useState({
    license: null,
    identity: null,
    selfie: null,
  });

  useEffect(() => {
    let active = true;

    async function loadApplication() {
      try {
        const response = await authedFetch("/api/auth/doctor-application");
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(
            json.message || "Could not load verification status.",
          );
        }
        if (active) {
          const current = json.data.application;
          setApplication(current);
          if (current?.status === "rejected") {
            setValues({
              specialty: MEDICAL_SPECIALTIES.includes(current.specialty)
                ? current.specialty
                : "",
              licenseNumber: current.licenseNumber || "",
              licenseIssuer: current.licenseIssuer || "",
              licenseYear: current.licenseYear || "",
            });
          }
        }
      } catch (loadError) {
        if (active)
          setError(loadError.message || "Could not load verification status.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadApplication();
    return () => {
      active = false;
    };
  }, []);

  function updateValue(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function selectFile(type, file) {
    if (!file) return;
    const config = DOCUMENTS.find((document) => document.key === type);
    if (
      file.size <= 0 ||
      file.size > MAX_FILE_SIZE ||
      !getContentType(file, config.acceptsPdf)
    ) {
      setFiles((current) => ({ ...current, [type]: null }));
      setError(
        "Choose a JPG, PNG, WebP, or allowed PDF file no larger than 10 MB.",
      );
      return;
    }

    setError("");
    setFiles((current) => ({ ...current, [type]: file }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    const missingFile = DOCUMENTS.find((document) => !files[document.key]);
    if (missingFile) {
      setError(`Upload your ${missingFile.label.toLowerCase()}.`);
      return;
    }

    const specialty = values.specialty.trim();
    const licenseNumber = values.licenseNumber.trim();
    const licenseIssuer = values.licenseIssuer.trim();
    const licenseYear = values.licenseYear.trim();
    const currentYear = new Date().getFullYear();
    if (
      !MEDICAL_SPECIALTIES.includes(specialty) ||
      licenseNumber.length < 3 ||
      licenseIssuer.length < 2 ||
      !/^(19|20)\d{2}$/.test(licenseYear) ||
      Number(licenseYear) > currentYear
    ) {
      setError(
        "Enter a valid specialty and license details before submitting.",
      );
      return;
    }

    setSubmitting(true);
    setProgress(0);
    const uploaded = {};
    const applicationId = crypto.randomUUID();

    try {
      const uid = auth.currentUser?.uid;
      if (!uid)
        throw new Error("Sign in again before submitting your application.");

      for (let index = 0; index < DOCUMENTS.length; index += 1) {
        const document = DOCUMENTS[index];
        const file = files[document.key];
        const contentType = getContentType(file, document.acceptsPdf);
        uploaded[document.key] = await uploadDocument(
          applicationId,
          document.key,
          file,
          contentType,
          (fileProgress) => {
            setProgress(
              Math.round(((index + fileProgress) / DOCUMENTS.length) * 100),
            );
          },
        );
      }

      const response = await authedFetch("/api/auth/doctor-application", {
        method: "POST",
        body: JSON.stringify({
          applicationId,
          specialty,
          licenseNumber,
          licenseIssuer,
          licenseYear,
          documents: uploaded,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not submit your application.");
      }

      setApplication(json.data.application);
      setFiles({ license: null, identity: null, selfie: null });
      setProgress(100);
    } catch (submitError) {
      if (Object.keys(uploaded).length > 0) {
        const cleanupResponse = await authedFetch(
          "/api/auth/doctor-application/uploads",
          {
            method: "DELETE",
            body: JSON.stringify({ applicationId }),
          },
        ).catch(() => null);
        if (!cleanupResponse?.ok) {
          console.error(
            "Could not clean up incomplete doctor application uploads.",
          );
        }
      }
      setError(submitError.message || "Could not submit your application.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <section className="rounded-2xl border border-border/70 bg-surface p-5 text-sm text-muted">
        Loading doctor verification status…
      </section>
    );
  }

  if (application?.status === "pending" || application?.status === "approved") {
    const approved = application.status === "approved";
    return (
      <section className="rounded-2xl border border-border/70 bg-surface p-5">
        <div className="flex items-start gap-3">
          {approved ? (
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />
          ) : (
            <Clock3 className="mt-0.5 size-5 shrink-0 text-amber-500" />
          )}
          <div>
            <h2 className="font-bold text-foreground">
              {approved
                ? "Doctor verification approved"
                : "Doctor verification in review"}
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted">
              {approved
                ? "Your account now has doctor verification."
                : "Your account remains a regular member while an administrator reviews your documents."}
            </p>
            {!approved && application.submittedAt && (
              <p className="mt-2 text-xs text-muted">
                Submitted{" "}
                {new Date(application.submittedAt).toLocaleDateString()}
              </p>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-border/70 bg-surface p-5">
      <div className="mb-5 flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <ShieldCheck className="size-5" />
        </div>
        <div>
          <h2 className="font-bold text-foreground">
            Apply for doctor verification
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Your account stays a regular member until an administrator approves
            your application. Verification documents are private and only
            available to you and authorized administrators.
          </p>
        </div>
      </div>

      {application?.status === "rejected" && (
        <div className="mb-4 rounded-xl border border-rose-500/25 bg-rose-500/5 p-3 text-sm">
          <p className="font-semibold text-rose-600 dark:text-rose-400">
            Your previous application was not approved.
          </p>
          {application.rejectionReason && (
            <p className="mt-1 text-muted">{application.rejectionReason}</p>
          )}
          <p className="mt-1 text-muted">
            Update your documents and submit again.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex gap-2 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-600 dark:text-rose-400"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
            Medical specialty
            <select
              required
              value={values.specialty}
              onChange={(event) => updateValue("specialty", event.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary"
            >
              <option value="" disabled>
                Choose your specialty
              </option>
              {MEDICAL_SPECIALTIES.map((specialty) => (
                <option key={specialty} value={specialty}>
                  {specialty}
                </option>
              ))}
            </select>
          </label>
          {[
            ["licenseNumber", "License number"],
            ["licenseIssuer", "Issuing authority"],
            ["licenseYear", "License issue year"],
          ].map(([field, label]) => (
            <label
              key={field}
              className="flex flex-col gap-1.5 text-xs font-semibold text-muted"
            >
              {label}
              <input
                required
                value={values[field]}
                onChange={(event) => updateValue(field, event.target.value)}
                type={field === "licenseYear" ? "number" : "text"}
                min={field === "licenseYear" ? 1950 : undefined}
                max={
                  field === "licenseYear" ? new Date().getFullYear() : undefined
                }
                className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary"
              />
            </label>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {DOCUMENTS.map((document) => (
            <label
              key={document.key}
              className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background/60 p-4 text-center hover:border-primary/60"
            >
              <input
                type="file"
                required={!files[document.key]}
                accept={
                  document.acceptsPdf
                    ? "image/jpeg,image/png,image/webp,application/pdf"
                    : "image/jpeg,image/png,image/webp"
                }
                className="sr-only"
                onChange={(event) => {
                  selectFile(document.key, event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              {files[document.key] ? (
                <FileText className="size-5 text-primary" />
              ) : (
                <Upload className="size-5 text-muted" />
              )}
              <span className="text-xs font-semibold text-foreground">
                {document.label}
              </span>
              <span className="max-w-full truncate text-[11px] text-muted">
                {files[document.key]?.name ||
                  (document.acceptsPdf
                    ? "Image or PDF, up to 10 MB"
                    : "JPG, PNG, or WebP, up to 10 MB")}
              </span>
            </label>
          ))}
        </div>

        {submitting && (
          <div aria-live="polite">
            <div className="h-2 overflow-hidden rounded-full bg-accent">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-1 text-right text-xs text-muted">
              Uploading {progress}%
            </p>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        >
          {submitting ? "Uploading and submitting…" : "Submit for review"}
        </button>
      </form>
    </section>
  );
}
