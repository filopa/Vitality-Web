"use client";

import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  FileText,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { authedFetch } from "@/lib/client/api";

const DOCUMENT_LABELS = {
  license: "Practice license",
  identity: "ID card or passport",
  selfie: "Selfie with identity document",
};

export default function DoctorApplicationsView() {
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reviewingUid, setReviewingUid] = useState("");
  const [loadingDocument, setLoadingDocument] = useState("");
  const [preview, setPreview] = useState(null);
  const [rejectionReasons, setRejectionReasons] = useState({});
  const [error, setError] = useState("");

  const loadApplications = useCallback(async () => {
    setError("");
    try {
      const response = await authedFetch("/api/admin/doctor-applications");
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not load doctor applications.");
      }
      setApplications(json.data.applications);
    } catch (loadError) {
      setError(loadError.message || "Could not load doctor applications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  async function openDocument(application, type) {
    const document = application.application.documents?.[type];
    if (!document?.path) {
      setError("This application is missing a verification document.");
      return;
    }

    const key = `${application.uid}:${type}`;
    setLoadingDocument(key);
    setError("");
    try {
      const response = await authedFetch(
        `/api/admin/doctor-applications/${encodeURIComponent(application.uid)}/documents/${encodeURIComponent(type)}`,
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not open this document.");
      }
      setPreview({
        url: json.data.downloadUrl,
        name: json.data.fileName || DOCUMENT_LABELS[type],
        contentType: json.data.contentType || document.contentType,
      });
    } catch (documentError) {
      console.error(
        "Could not load a private doctor verification document:",
        documentError,
      );
      setError(documentError.message || "Could not open this document.");
    } finally {
      setLoadingDocument("");
    }
  }

  async function reviewApplication(application, decision) {
    const rejectionReason = String(
      rejectionReasons[application.uid] ?? "",
    ).trim();
    if (decision === "reject" && rejectionReason.length < 3) {
      setError("Add a short reason before rejecting an application.");
      return;
    }

    setReviewingUid(application.uid);
    setError("");
    try {
      const response = await authedFetch(
        `/api/admin/doctor-applications/${encodeURIComponent(application.uid)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ decision, rejectionReason }),
        },
      );
      const json = await response.json();
      if (response.status === 409) {
        await loadApplications();
        setError(json.message || "This application was already reviewed.");
        return;
      }
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not save this review.");
      }
      if (decision === "reopen") {
        await loadApplications();
      } else {
        setApplications((current) =>
          current.filter((entry) => entry.uid !== application.uid),
        );
      }
    } catch (reviewError) {
      setError(reviewError.message || "Could not save this review.");
    } finally {
      setReviewingUid("");
    }
  }

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground antialiased">
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-28 pt-8 sm:px-6 lg:pb-12">
        <header className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Doctor verification
            </h1>
            <p className="mt-1 text-sm text-muted">
              Review private identity and license documents before granting
              verified doctor status.
            </p>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-sm text-rose-600 dark:text-rose-400"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <p className="rounded-2xl border border-border bg-surface p-5 text-sm text-muted">
            Loading applications…
          </p>
        ) : applications.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-8 text-center">
            <CheckCircle2 className="mx-auto size-8 text-emerald-500" />
            <p className="mt-3 font-semibold">No applications need review</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {applications.map((entry) => (
              <article
                key={entry.uid}
                className="rounded-2xl border border-border/70 bg-surface p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">{entry.name}</h2>
                    <p className="text-sm text-muted">
                      {entry.username ? `@${entry.username}` : entry.email}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                      entry.application.status === "pending"
                        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {entry.application.status === "pending" ? (
                      <Clock3 className="size-3.5" />
                    ) : (
                      <XCircle className="size-3.5" />
                    )}
                    {entry.application.status === "pending"
                      ? "Pending"
                      : "Rejected"}
                  </span>
                </div>

                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted">Specialty</dt>
                    <dd className="mt-0.5 font-medium">
                      {entry.application.specialty}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">License number</dt>
                    <dd className="mt-0.5 font-medium">
                      {entry.application.licenseNumber}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Issuing authority</dt>
                    <dd className="mt-0.5 font-medium">
                      {entry.application.licenseIssuer}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Issue year</dt>
                    <dd className="mt-0.5 font-medium">
                      {entry.application.licenseYear}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  {Object.entries(DOCUMENT_LABELS).map(([type, label]) => {
                    const key = `${entry.uid}:${type}`;
                    return (
                      <button
                        key={type}
                        type="button"
                        disabled={loadingDocument === key}
                        onClick={() => openDocument(entry, type)}
                        className="flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-xs font-semibold transition hover:border-primary/50 hover:bg-primary/5 disabled:opacity-60"
                      >
                        <FileText className="size-4 text-primary" />
                        {loadingDocument === key ? "Loading…" : label}
                      </button>
                    );
                  })}
                </div>

                {entry.application.status === "pending" ? (
                  <label className="mt-4 flex flex-col gap-1.5 text-xs font-semibold text-muted">
                    Rejection reason (required only when rejecting)
                    <textarea
                      value={rejectionReasons[entry.uid] || ""}
                      onChange={(event) =>
                        setRejectionReasons((current) => ({
                          ...current,
                          [entry.uid]: event.target.value,
                        }))
                      }
                      maxLength={500}
                      rows={2}
                      className="resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal text-foreground outline-none focus:border-primary"
                    />
                  </label>
                ) : (
                  entry.application.rejectionReason && (
                    <p className="mt-4 rounded-xl bg-rose-500/5 p-3 text-sm text-muted">
                      <span className="font-semibold text-foreground">
                        Previous rejection reason:{" "}
                      </span>
                      {entry.application.rejectionReason}
                    </p>
                  )
                )}

                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  {entry.application.status === "rejected" ? (
                    <button
                      type="button"
                      disabled={reviewingUid === entry.uid}
                      onClick={() => reviewApplication(entry, "reopen")}
                      className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
                    >
                      <Clock3 className="size-4" />
                      {reviewingUid === entry.uid
                        ? "Reopening…"
                        : "Reopen for review"}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={reviewingUid === entry.uid}
                        onClick={() => reviewApplication(entry, "reject")}
                        className="inline-flex items-center gap-2 rounded-xl border border-rose-500/30 px-4 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-500/10 disabled:opacity-60 dark:text-rose-400"
                      >
                        <XCircle className="size-4" />
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={reviewingUid === entry.uid}
                        onClick={() => reviewApplication(entry, "approve")}
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
                      >
                        <CheckCircle2 className="size-4" />
                        {reviewingUid === entry.uid
                          ? "Saving…"
                          : "Approve and verify"}
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <button
            type="button"
            aria-label="Close document preview"
            onClick={() => setPreview(null)}
            className="absolute inset-0"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label={preview.name}
            className="relative z-10 flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-surface"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border p-3">
              <h2 className="truncate text-sm font-semibold">{preview.name}</h2>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold hover:bg-accent"
              >
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-2">
              {preview.contentType?.startsWith("image/") ? (
                // biome-ignore lint/performance/noImgElement: Private object URLs must not go through the image optimizer.
                <img
                  src={preview.url}
                  alt={preview.name}
                  className="mx-auto max-h-[75vh] max-w-full object-contain"
                />
              ) : (
                <iframe
                  title={preview.name}
                  src={preview.url}
                  className="h-[75vh] w-full border-0"
                />
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
