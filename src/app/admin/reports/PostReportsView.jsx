"use client";

import { Check, Flag, ShieldAlert, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { authedFetch } from "@/lib/client/api";

const REASONS = {
  spam: "Spam",
  misinformation: "Misinformation",
  harassment: "Harassment",
  inappropriate: "Inappropriate content",
  other: "Other",
};

export default function PostReportsView() {
  const [status, setStatus] = useState("pending");
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState("");
  const [error, setError] = useState("");

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await authedFetch(`/api/admin/reports?status=${status}`);
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not load reports.");
      }
      setReports(json.data.reports);
    } catch (loadError) {
      setError(loadError.message || "Could not load reports.");
      setReports([]);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  async function review(report, action) {
    const key = report.id;
    setPendingId(key);
    setError("");
    try {
      const response = await authedFetch(
        `/api/admin/reports/${encodeURIComponent(report.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not review this report.");
      }
      setReports((current) => current.filter((entry) => entry.id !== key));
    } catch (reviewError) {
      setError(reviewError.message || "Could not review this report.");
    } finally {
      setPendingId("");
    }
  }

  return (
    <main className="flex flex-col gap-6">
      <header>
        <div className="flex items-center gap-2 text-sm font-semibold text-primary">
          <Flag size={17} />
          Administration
        </div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Post reports</h1>
        <p className="mt-1 text-sm text-muted">
          Review community reports. Hiding a post keeps it recoverable.
        </p>
      </header>

      <div className="flex gap-2">
        {["pending", "resolved"].map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setStatus(item)}
            aria-pressed={status === item}
            className={`rounded-full px-4 py-2 text-sm font-semibold capitalize ${
              status === item
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-500/10 p-4 text-sm text-red-600"
        >
          {error}
        </p>
      )}
      {loading ? (
        <p className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">
          Loading reports…
        </p>
      ) : reports.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-muted">
          No {status} reports.
        </p>
      ) : (
        <section
          aria-label={`${status} reports`}
          className="flex flex-col gap-3"
        >
          {reports.map((report) => (
            <article
              key={report.id}
              className="rounded-2xl border border-border bg-surface p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-700">
                  <ShieldAlert size={14} />
                  {REASONS[report.reason] || "Other"}
                </span>
                <time className="text-xs text-muted">
                  {new Date(report.createdAt).toLocaleString()}
                </time>
              </div>
              <p className="mt-3 text-sm text-muted">
                Reported by {report.reporterName} · Post by{" "}
                {report.postAuthorName}
              </p>
              {report.postExcerpt && (
                <blockquote className="mt-3 whitespace-pre-wrap rounded-xl bg-background p-4 text-sm leading-6">
                  {report.postExcerpt}
                </blockquote>
              )}
              {report.details && (
                <p className="mt-3 text-sm">
                  <span className="font-semibold">Details: </span>
                  {report.details}
                </p>
              )}
              {report.status === "resolved" && (
                <p className="mt-3 text-xs text-muted">
                  {report.resolution === "post_hidden"
                    ? "Post hidden"
                    : "Report dismissed"}
                </p>
              )}
              {report.status === "pending" && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={pendingId === report.id}
                    onClick={() => review(report, "dismiss")}
                    className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold hover:bg-accent disabled:opacity-50"
                  >
                    <X size={16} />
                    Dismiss
                  </button>
                  <button
                    type="button"
                    disabled={pendingId === report.id}
                    onClick={() => review(report, "hide")}
                    className="inline-flex items-center gap-2 rounded-xl border border-red-500/30 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    <Check size={16} />
                    {pendingId === report.id ? "Saving…" : "Hide post"}
                  </button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
