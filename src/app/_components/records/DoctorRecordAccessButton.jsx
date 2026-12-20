"use client";

import {
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";

function formatSize(size) {
  if (!Number.isFinite(size)) return "";
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export default function DoctorRecordAccessButton({
  patientUid,
  patientName = "Patient",
  compact = false,
}) {
  const { userData } = useApp();
  const isVerifiedDoctor =
    userData?.type === "doctor" && userData?.verified === true;
  const canShow = Boolean(
    isVerifiedDoctor && patientUid && userData?.uid && patientUid !== userData.uid,
  );

  const [status, setStatus] = useState("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [viewerOpen, setViewerOpen] = useState(false);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [patientData, setPatientData] = useState(null);
  const [openingId, setOpeningId] = useState(null);

  useEffect(() => {
    if (!canShow) return;
    let active = true;
    (async () => {
      try {
        const res = await authedFetch(
          `/api/auth/records/access?patientUid=${encodeURIComponent(patientUid)}`,
        );
        const json = await res.json().catch(() => null);
        if (active && res.ok && json?.success) {
          setStatus(json.data?.status || "none");
        } else if (active) {
          setStatus("none");
        }
      } catch {
        if (active) setStatus("none");
      }
    })();
    return () => {
      active = false;
    };
  }, [canShow, patientUid]);

  if (!canShow || status === "loading") return null;

  async function handleRequestAccess() {
    setBusy(true);
    setError("");
    try {
      const res = await authedFetch("/api/auth/records/access", {
        method: "POST",
        body: JSON.stringify({ patientUid }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || "Could not send access request.");
      }
      setStatus(json.data?.status || "pending");
    } catch (err) {
      setError(err.message || "Could not send access request.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenViewer() {
    setViewerOpen(true);
    setRecordsLoading(true);
    setError("");
    try {
      const res = await authedFetch(
        `/api/auth/records/patient/${encodeURIComponent(patientUid)}`,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        if (res.status === 403) setStatus("revoked");
        throw new Error(json?.message || "Could not load patient records.");
      }
      setPatientData(json.data);
    } catch (err) {
      setError(err.message || "Could not load patient records.");
      setPatientData(null);
    } finally {
      setRecordsLoading(false);
    }
  }

  async function handleOpenFile(record) {
    setOpeningId(record.id);
    setError("");
    try {
      const res = await authedFetch(
        `/api/auth/records/${encodeURIComponent(record.id)}/file?patientUid=${encodeURIComponent(patientUid)}`,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.data?.downloadUrl) {
        throw new Error(json?.message || "Could not open this report.");
      }
      window.open(json.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err.message || "Could not open this report.");
    } finally {
      setOpeningId(null);
    }
  }

  const buttonClasses = compact
    ? "inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition"
    : "inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition";

  return (
    <>
      {status === "approved" ? (
        <button
          type="button"
          onClick={handleOpenViewer}
          title="View patient medical records"
          aria-label={`View ${patientName}'s medical records`}
          className={`${buttonClasses} border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400`}
        >
          <FileText size={15} />
          <span className={compact ? "hidden sm:inline" : ""}>
            View records
          </span>
        </button>
      ) : status === "pending" ? (
        <span
          title="Waiting for patient approval"
          className={`${buttonClasses} cursor-default border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400`}
        >
          <Clock size={14} />
          <span className={compact ? "hidden sm:inline" : ""}>
            Access pending
          </span>
        </span>
      ) : (
        <button
          type="button"
          onClick={handleRequestAccess}
          disabled={busy}
          title="Request access to patient medical records"
          aria-label={`Request access to ${patientName}'s medical records`}
          className={`${buttonClasses} border-primary/40 bg-primary/10 text-foreground hover:bg-primary/20 disabled:opacity-50`}
        >
          <Lock size={14} className="text-primary" />
          <span className={compact ? "hidden sm:inline" : ""}>
            {busy ? "Requesting…" : "Request records"}
          </span>
        </button>
      )}

      {!viewerOpen && error && (
        <p role="alert" className="text-xs text-red-500">
          {error}
        </p>
      )}

      {viewerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <button
            type="button"
            aria-label="Close patient records"
            onClick={() => setViewerOpen(false)}
            className="absolute inset-0 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="patient-records-title"
            className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-border bg-surface p-6 text-foreground shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
              <div className="flex items-center gap-2.5">
                <div className="grid size-10 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <h2
                    id="patient-records-title"
                    className="text-base font-bold"
                  >
                    {patientData?.patient?.name || patientName}&apos;s Medical
                    Records
                  </h2>
                  <p className="text-xs text-muted">
                    Shared privately with patient consent
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewerOpen(false)}
                aria-label="Close"
                className="rounded-lg p-1.5 text-muted hover:bg-accent hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>

            {error && (
              <p
                role="alert"
                className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-400"
              >
                {error}
              </p>
            )}

            {recordsLoading ? (
              <p className="py-10 text-center text-sm text-muted">
                Loading patient records…
              </p>
            ) : patientData ? (
              <div className="mt-5 flex flex-col gap-5">
                {patientData.patient?.vitals && (
                  <div className="grid grid-cols-3 gap-3 rounded-2xl border border-border bg-background/60 p-4 text-center">
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-muted">
                        Height
                      </p>
                      <p className="mt-1 text-base font-bold">
                        {patientData.patient.vitals.height
                          ? `${patientData.patient.vitals.height} cm`
                          : "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-muted">
                        Weight
                      </p>
                      <p className="mt-1 text-base font-bold">
                        {patientData.patient.vitals.weight
                          ? `${patientData.patient.vitals.weight} kg`
                          : "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-muted">
                        Blood Type
                      </p>
                      <p className="mt-1 text-base font-bold">
                        {patientData.patient.vitals.bloodType
                          ? `${patientData.patient.vitals.bloodType}${patientData.patient.vitals.bloodRh === "NEG" ? "-" : "+"}`
                          : "—"}
                      </p>
                    </div>
                  </div>
                )}

                {patientData.records?.length > 0 ? (
                  <div className="flex flex-col gap-3">
                    {patientData.records.map((record) => (
                      <div
                        key={record.id}
                        className="flex flex-col gap-2 rounded-2xl border border-border bg-background/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <FileText
                              size={16}
                              className="shrink-0 text-primary"
                            />
                            <p className="truncate text-sm font-bold">
                              {record.title}
                            </p>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">
                            {record.category} · {record.recordDate}
                            {record.media?.size
                              ? ` · ${formatSize(record.media.size)}`
                              : ""}
                          </p>
                          {record.notes && (
                            <p className="mt-1 text-xs text-muted">
                              {record.notes}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={openingId === record.id}
                          onClick={() => handleOpenFile(record)}
                          className="shrink-0 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                        >
                          {openingId === record.id
                            ? "Opening…"
                            : "View / download"}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted">
                    <CheckCircle2
                      size={24}
                      className="mx-auto mb-2 text-emerald-500"
                    />
                    Access is approved, but this patient has not uploaded any
                    medical reports yet.
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
