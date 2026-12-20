"use client";

import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock3,
  FileText,
  Pencil,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { authedFetch } from "@/lib/client/api";
import { putToB2 } from "@/lib/client/upload";
import ConfirmDialog from "../_components/ui/ConfirmDialog";
import {
  MAX_DOCTOR_ACHIEVEMENT_SIZE,
  MAX_DOCTOR_ACHIEVEMENTS,
} from "@/lib/doctor-achievements";

const ACCEPTED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

const STATUS_LABELS = {
  pending: "Pending review",
  approved: "Verified",
  rejected: "Rejected",
};

function getContentType(file) {
  const declaredType = file.type.toLowerCase();
  if (ACCEPTED_TYPES.includes(declaredType)) return declaredType;

  const extension = file.name.split(".").pop()?.toLowerCase();
  return (
    {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      pdf: "application/pdf",
    }[extension] || ""
  );
}

export default function DoctorAchievements() {
  const fileInputRef = useRef(null);
  const [achievements, setAchievements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [confirmAchievement, setConfirmAchievement] = useState(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState("");
  const [file, setFile] = useState(null);
  const [values, setValues] = useState({
    title: "",
    issuer: "",
    year: String(new Date().getFullYear()),
    description: "",
  });

  useEffect(() => {
    let active = true;

    async function loadAchievements() {
      try {
        const response = await authedFetch("/api/auth/doctor-achievements", {
          cache: "no-store",
        });
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load your achievements.");
        }
        if (!Array.isArray(json.data?.achievements)) {
          throw new Error("The achievements response was invalid.");
        }
        if (active) setAchievements(json.data.achievements);
      } catch (loadError) {
        if (active) {
          setError(loadError.message || "Could not load your achievements.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAchievements();
    return () => {
      active = false;
    };
  }, []);

  function resetForm() {
    setEditingId("");
    setFile(null);
    setValues({
      title: "",
      issuer: "",
      year: String(new Date().getFullYear()),
      description: "",
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function beginEdit(achievement) {
    setEditingId(achievement.id);
    setValues({
      title: achievement.title,
      issuer: achievement.issuer,
      year: String(achievement.year || ""),
      description: achievement.description || "",
    });
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setError("");
  }

  function selectFile(selectedFile) {
    if (!selectedFile) {
      setFile(null);
      return;
    }

    if (
      selectedFile.size <= 0 ||
      selectedFile.size > MAX_DOCTOR_ACHIEVEMENT_SIZE ||
      !getContentType(selectedFile)
    ) {
      setFile(null);
      setError("Choose a PDF, JPG, PNG, or WebP file no larger than 10 MB.");
      return;
    }
    setError("");
    setFile(selectedFile);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (!file) {
      setError(
        "Attach the certificate or document that supports this achievement.",
      );
      return;
    }

    const title = values.title.trim();
    const issuer = values.issuer.trim();
    const description = values.description.trim();
    const year = Number(values.year);
    const currentYear = new Date().getFullYear();
    if (
      title.length < 2 ||
      title.length > 120 ||
      issuer.length < 2 ||
      issuer.length > 120 ||
      !Number.isInteger(year) ||
      year < 1900 ||
      year > currentYear ||
      description.length > 500
    ) {
      setError(
        "Enter a valid title, issuing organization, year, and description.",
      );
      return;
    }

    setSubmitting(true);
    setProgress(0);
    const achievementId = editingId || crypto.randomUUID();
    const uploadId = crypto.randomUUID();
    const contentType = getContentType(file);

    try {
      const uploadResponse = await authedFetch(
        "/api/auth/doctor-achievements/upload-url",
        {
          method: "POST",
          body: JSON.stringify({
            achievementId,
            uploadId,
            contentType,
            size: file.size,
          }),
        },
      );
      const uploadJson = await uploadResponse.json();
      if (!uploadResponse.ok || !uploadJson.success) {
        throw new Error(
          uploadJson.message || "Could not prepare certificate upload.",
        );
      }

      await putToB2({
        uploadUrl: uploadJson.data.uploadUrl,
        headers: uploadJson.data.headers,
        file,
        onProgress: setProgress,
      });

      const response = await authedFetch("/api/auth/doctor-achievements", {
        method: "POST",
        body: JSON.stringify({
          achievementId,
          uploadId,
          key: uploadJson.data.key,
          title,
          issuer,
          year,
          description,
          fileName: file.name,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not submit this achievement.");
      }

      setAchievements((current) => [
        json.data.achievement,
        ...current.filter((item) => item.id !== achievementId),
      ]);
      resetForm();
    } catch (submitError) {
      setError(submitError.message || "Could not submit this achievement.");
    } finally {
      setSubmitting(false);
      setProgress(0);
    }
  }

  function deleteAchievement(achievement) {
    setConfirmAchievement(achievement);
  }

  async function confirmDeleteAchievement() {
    const achievement = confirmAchievement;
    if (!achievement) return;

    setDeletingId(achievement.id);
    setError("");
    try {
      const response = await authedFetch(
        `/api/auth/doctor-achievements/${encodeURIComponent(achievement.id)}`,
        { method: "DELETE" },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not remove this achievement.");
      }
      setAchievements((current) =>
        current.filter((item) => item.id !== achievement.id),
      );
      if (editingId === achievement.id) resetForm();
      setConfirmAchievement(null);
    } catch (deleteError) {
      setError(deleteError.message || "Could not remove this achievement.");
    } finally {
      setDeletingId("");
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-surface/90 p-5 shadow-sm">
      <header className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Award className="size-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold">Certificates & achievements</h2>
          <p className="mt-1 text-xs leading-5 text-muted">
            Submit certificates for admin review. Only verified achievement
            details appear on your public profile; uploaded files stay private.
          </p>
        </div>
      </header>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-sm text-rose-600 dark:text-rose-400"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          Achievement or certificate title
          <input
            required
            maxLength={120}
            value={values.title}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                title: event.target.value,
              }))
            }
            className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-normal text-foreground outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          Issuing organization
          <input
            required
            maxLength={120}
            value={values.issuer}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                issuer: event.target.value,
              }))
            }
            className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-normal text-foreground outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          Year
          <input
            required
            type="number"
            min="1900"
            max={new Date().getFullYear()}
            value={values.year}
            onChange={(event) =>
              setValues((current) => ({ ...current, year: event.target.value }))
            }
            className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-normal text-foreground outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted sm:col-span-2">
          Description (optional)
          <textarea
            rows={2}
            maxLength={500}
            value={values.description}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                description: event.target.value,
              }))
            }
            className="resize-y rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-normal text-foreground outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted sm:col-span-2">
          Certificate or supporting document (PDF, JPG, PNG, WebP; up to 10 MB)
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            onChange={(event) => selectFile(event.target.files?.[0])}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:font-semibold file:text-primary"
          />
          {editingId && (
            <span className="font-normal">
              Attach the document again. Editing a verified achievement hides it
              from your public profile until it is approved again.
            </span>
          )}
        </label>
        {submitting && (
          <p className="text-xs text-muted sm:col-span-2" aria-live="polite">
            Uploading certificate: {progress}%
          </p>
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button
            type="submit"
            disabled={
              submitting ||
              (achievements.length >= MAX_DOCTOR_ACHIEVEMENTS && !editingId)
            }
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
          >
            <Upload className="size-4" />
            {submitting
              ? "Submitting…"
              : editingId
                ? "Update and resubmit"
                : "Submit for review"}
          </button>
          {editingId && (
            <button
              type="button"
              disabled={submitting}
              onClick={resetForm}
              className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60"
            >
              Cancel
            </button>
          )}
        </div>
        {achievements.length >= MAX_DOCTOR_ACHIEVEMENTS && !editingId && (
          <p className="text-xs text-muted sm:col-span-2">
            You have reached the {MAX_DOCTOR_ACHIEVEMENTS}-achievement limit.
          </p>
        )}
      </form>

      <div className="border-t border-border/70 pt-4">
        <h3 className="text-sm font-bold">Your submissions</h3>
        {loading ? (
          <p className="mt-3 text-sm text-muted">Loading submissions…</p>
        ) : achievements.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            You have not submitted any certificates or achievements yet.
          </p>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            {achievements.map((achievement) => (
              <article
                key={achievement.id}
                className="rounded-xl border border-border/70 bg-background/70 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-semibold">{achievement.title}</h4>
                    <p className="mt-0.5 text-xs text-muted">
                      {achievement.issuer}
                      {achievement.year ? ` · ${achievement.year}` : ""}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                      achievement.status === "approved"
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : achievement.status === "rejected"
                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                          : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {achievement.status === "approved" ? (
                      <CheckCircle2 className="size-3.5" />
                    ) : achievement.status === "rejected" ? (
                      <XCircle className="size-3.5" />
                    ) : (
                      <Clock3 className="size-3.5" />
                    )}
                    {STATUS_LABELS[achievement.status] || "Pending review"}
                  </span>
                </div>
                {achievement.description && (
                  <p className="mt-2 text-sm leading-5 text-muted">
                    {achievement.description}
                  </p>
                )}
                {achievement.fileName && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                    <FileText className="size-3.5" />
                    {achievement.fileName}
                  </p>
                )}
                {achievement.rejectionReason && (
                  <p className="mt-2 rounded-lg bg-rose-500/5 p-2 text-xs text-rose-600 dark:text-rose-400">
                    Review note: {achievement.rejectionReason}
                  </p>
                )}
                <button
                  type="button"
                  disabled={submitting || deletingId === achievement.id}
                  onClick={() => beginEdit(achievement)}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline disabled:opacity-60"
                >
                  <Pencil className="size-3.5" />
                  Edit and resubmit
                </button>
                <button
                  type="button"
                  disabled={submitting || Boolean(deletingId)}
                  onClick={() => deleteAchievement(achievement)}
                  className="ml-4 mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:underline disabled:opacity-60 dark:text-rose-400"
                >
                  <Trash2 className="size-3.5" />
                  {deletingId === achievement.id ? "Removing…" : "Remove"}
                </button>
              </article>
            ))}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(confirmAchievement)}
        title="Remove achievement"
        message={
          confirmAchievement
            ? `Remove "${confirmAchievement.title}"? It will disappear from your public profile.`
            : ""
        }
        confirmLabel="Remove"
        busy={Boolean(deletingId)}
        onConfirm={confirmDeleteAchievement}
        onCancel={() => setConfirmAchievement(null)}
      />
    </section>
  );
}
