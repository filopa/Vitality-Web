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

export default function DoctorAchievementsView() {
  const [achievements, setAchievements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reviewingId, setReviewingId] = useState("");
  const [loadingDocument, setLoadingDocument] = useState("");
  const [preview, setPreview] = useState(null);
  const [rejectionReasons, setRejectionReasons] = useState({});
  const [error, setError] = useState("");

  const loadAchievements = useCallback(async () => {
    setError("");
    try {
      const response = await authedFetch("/api/admin/doctor-achievements", {
        cache: "no-store",
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not load doctor achievements.");
      }
      if (!Array.isArray(json.data?.achievements)) {
        throw new Error("The achievements response was invalid.");
      }
      setAchievements(json.data.achievements);
    } catch (loadError) {
      setError(loadError.message || "Could not load doctor achievements.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAchievements();
  }, [loadAchievements]);

  async function openDocument(entry) {
    const key = `${entry.uid}:${entry.id}`;
    setLoadingDocument(key);
    setError("");
    try {
      const response = await authedFetch(
        `/api/admin/doctor-achievements/${encodeURIComponent(entry.uid)}/${encodeURIComponent(entry.id)}/document`,
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not open this certificate.");
      }
      setPreview({
        url: json.data.downloadUrl,
        name: json.data.fileName || "Certificate",
        contentType: json.data.contentType || "",
      });
    } catch (documentError) {
      setError(documentError.message || "Could not open this certificate.");
    } finally {
      setLoadingDocument("");
    }
  }

  async function reviewAchievement(entry, decision) {
    const rejectionReason = String(rejectionReasons[entry.id] ?? "").trim();
    if (decision === "reject" && rejectionReason.length < 3) {
      setError("Add a short reason before rejecting an achievement.");
      return;
    }

    const key = `${entry.uid}:${entry.id}`;
    setReviewingId(key);
    setError("");
    try {
      const response = await authedFetch(
        `/api/admin/doctor-achievements/${encodeURIComponent(entry.uid)}/${encodeURIComponent(entry.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ decision, rejectionReason }),
        },
      );
      const json = await response.json();
      if (response.status === 409) {
        await loadAchievements();
        setError(json.message || "This achievement was already reviewed.");
        return;
      }
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not save this review.");
      }
      setAchievements((current) =>
        current.filter(
          (item) => !(item.uid === entry.uid && item.id === entry.id),
        ),
      );
    } catch (reviewError) {
      setError(reviewError.message || "Could not save this review.");
    } finally {
      setReviewingId("");
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <ShieldCheck className="size-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Doctor achievements
          </h1>
          <p className="mt-1 text-sm text-muted">
            Verify submitted certificates before achievement details appear on
            public doctor profiles. Supporting files remain private.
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
          Loading achievements…
        </p>
      ) : achievements.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center">
          <CheckCircle2 className="mx-auto size-8 text-emerald-500" />
          <p className="mt-3 font-semibold">No achievements need review</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {achievements.map((entry) => {
            const key = `${entry.uid}:${entry.id}`;
            return (
              <article
                key={key}
                className="rounded-2xl border border-border/70 bg-surface p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">
                      {entry.achievement.title}
                    </h2>
                    <p className="text-sm text-muted">
                      {entry.username ? `@${entry.username}` : entry.email}
                      {entry.name ? ` · ${entry.name}` : ""}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    <Clock3 className="size-3.5" />
                    Pending
                  </span>
                </div>

                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted">Issuing organization</dt>
                    <dd className="mt-0.5 font-medium">
                      {entry.achievement.issuer}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Year</dt>
                    <dd className="mt-0.5 font-medium">
                      {entry.achievement.year || "Not provided"}
                    </dd>
                  </div>
                  {entry.achievement.description && (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-muted">Description</dt>
                      <dd className="mt-0.5 whitespace-pre-wrap font-medium">
                        {entry.achievement.description}
                      </dd>
                    </div>
                  )}
                </dl>

                <button
                  type="button"
                  disabled={loadingDocument === key}
                  onClick={() => openDocument(entry)}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-xs font-semibold transition hover:border-primary/50 hover:bg-primary/5 disabled:opacity-60 sm:w-auto"
                >
                  <FileText className="size-4 text-primary" />
                  {loadingDocument === key
                    ? "Loading certificate…"
                    : entry.achievement.fileName || "Open private certificate"}
                </button>

                <label className="mt-4 flex flex-col gap-1.5 text-xs font-semibold text-muted">
                  Rejection reason (required only when rejecting)
                  <textarea
                    value={rejectionReasons[entry.id] || ""}
                    onChange={(event) =>
                      setRejectionReasons((current) => ({
                        ...current,
                        [entry.id]: event.target.value,
                      }))
                    }
                    maxLength={500}
                    rows={2}
                    className="resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal text-foreground outline-none focus:border-primary"
                  />
                </label>

                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    disabled={reviewingId === key}
                    onClick={() => reviewAchievement(entry, "reject")}
                    className="inline-flex items-center gap-2 rounded-xl border border-rose-500/30 px-4 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-500/10 disabled:opacity-60 dark:text-rose-400"
                  >
                    <XCircle className="size-4" />
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={reviewingId === key}
                    onClick={() => reviewAchievement(entry, "approve")}
                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
                  >
                    <CheckCircle2 className="size-4" />
                    {reviewingId === key ? "Saving…" : "Approve"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <button
            type="button"
            aria-label="Close certificate preview"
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
    </main>
  );
}
