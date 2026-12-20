"use client";

import {
  Clock,
  FileText,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { uploadToStorage } from "@/lib/client/upload";
import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { CARD } from "../_components/dashboard/ui/primitives";
import DoctorRecordAccessButton from "../_components/records/DoctorRecordAccessButton";
import ConfirmDialog from "../_components/ui/ConfirmDialog";

const CATEGORIES = [
  "Lab analysis",
  "Radiology",
  "Prescription",
  "Doctor report",
  "Scan",
  "Other",
];

function formatSize(size) {
  if (!Number.isFinite(size)) return "";
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export default function RecordsPage() {
  const { user, userData, loading: authLoading } = useApp();
  const isVerifiedDoctor =
    userData?.type === "doctor" && userData?.verified === true;
  const fileInputRef = useRef(null);
  const [records, setRecords] = useState([]);
  const [accessRequests, setAccessRequests] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [doctorPatients, setDoctorPatients] = useState([]);
  const [activeTab, setActiveTab] = useState("mine");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [editingRecord, setEditingRecord] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [decidingDoctorUid, setDecidingDoctorUid] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingRecord, setDeletingRecord] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [file, setFile] = useState(null);
  const [today, setToday] = useState("");
  const [form, setForm] = useState({
    title: "",
    category: "Lab analysis",
    recordDate: "",
    notes: "",
  });

  useEffect(() => {
    const localToday = new Date();
    const isoDate = [
      localToday.getFullYear(),
      String(localToday.getMonth() + 1).padStart(2, "0"),
      String(localToday.getDate()).padStart(2, "0"),
    ].join("-");
    setToday(isoDate);
    setForm((current) =>
      current.recordDate ? current : { ...current, recordDate: isoDate },
    );
  }, []);

  const loadRecords = useCallback(
    async (isActive = () => true) => {
      if (!user) return;
      setLoading(true);
      setLoadError("");
      try {
        const [response, accessResponse, patientsResponse] = await Promise.all([
          authedFetch("/api/auth/records"),
          authedFetch("/api/auth/records/access"),
          isVerifiedDoctor
            ? authedFetch("/api/auth/records/access?role=doctor").catch(
                () => null,
              )
            : Promise.resolve(null),
        ]);
        const json = await response.json();
        const accessJson = await accessResponse.json().catch(() => null);
        const patientsJson = patientsResponse?.ok
          ? await patientsResponse.json().catch(() => null)
          : null;
        if (!isActive()) return;
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load medical records.");
        }
        if (!Array.isArray(json.data?.records)) {
          throw new Error("The medical records response was invalid.");
        }
        setRecords(json.data.records);
        if (accessResponse.ok && Array.isArray(accessJson?.data?.requests)) {
          setAccessRequests(accessJson.data.requests);
        }
        if (accessResponse.ok && Array.isArray(accessJson?.data?.auditLogs)) {
          setAuditLogs(accessJson.data.auditLogs);
        }
        if (Array.isArray(patientsJson?.data?.patients)) {
          setDoctorPatients(patientsJson.data.patients);
        }
      } catch (loadError) {
        if (isActive()) {
          setLoadError(loadError.message || "Could not load medical records.");
        }
      } finally {
        if (isActive()) setLoading(false);
      }
    },
    [isVerifiedDoctor, user],
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      setRecords([]);
      setLoadError("");
      return;
    }

    let active = true;
    loadRecords(() => active);
    return () => {
      active = false;
    };
  }, [authLoading, loadRecords, user]);

  const closeForm = useCallback(() => {
    if (saving) return;
    setOpen(false);
    setError("");
    setFile(null);
    setUploadProgress(0);
  }, [saving]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === "Escape") closeForm();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [closeForm, open]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    if (!file) {
      setError("Choose a PDF or image file.");
      return;
    }
    if (!form.title.trim()) {
      setError("Enter a report title.");
      return;
    }

    setSaving(true);
    try {
      const media = await uploadToStorage({
        kind: "medical-report",
        file,
        onProgress: setUploadProgress,
      });
      const res = await authedFetch("/api/auth/records", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          media: {
            ...media,
            fileName: file.name,
            contentType: file.type,
            size: file.size,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success)
        throw new Error(json.message || "Could not save the medical report.");

      setRecords((current) => [json.data.record, ...current]);
      setForm({
        title: "",
        category: "Lab analysis",
        recordDate: today,
        notes: "",
      });
      setFile(null);
      setUploadProgress(0);
      setOpen(false);
    } catch (err) {
      setError(err.message || "Could not upload the medical report.");
    } finally {
      setSaving(false);
    }
  };

  const handleAccessDecision = async (doctorUid, action) => {
    setError("");
    setDecidingDoctorUid(doctorUid);
    try {
      const res = await authedFetch("/api/auth/records/access", {
        method: "PATCH",
        body: JSON.stringify({ doctorUid, action }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(
          json?.message || "Could not update doctor access permission.",
        );
      }
      setAccessRequests((current) =>
        current.map((req) =>
          req.doctorUid === doctorUid
            ? { ...req, status: json.data.status, decidedAt: json.data.decidedAt }
            : req,
        ),
      );
    } catch (err) {
      setError(err.message || "Could not update doctor access permission.");
    } finally {
      setDecidingDoctorUid("");
    }
  };

  const handleOpenRecord = async (record) => {
    setError("");
    if (record.media?.provider !== "b2-private" && record.media?.publicUrl) {
      window.open(record.media.publicUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setOpeningId(record.id);
    try {
      const res = await authedFetch(
        `/api/auth/records/${encodeURIComponent(record.id)}/file`,
      );
      const json = await res.json();
      if (!res.ok || !json.success || !json.data?.downloadUrl) {
        throw new Error(json.message || "Could not open this medical report.");
      }
      window.open(json.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err.message || "Could not open this medical report.");
    } finally {
      setOpeningId(null);
    }
  };

  const handleDelete = (id) => {
    setConfirmDeleteId(id);
  };

  const confirmDeleteRecord = async () => {
    if (!confirmDeleteId) return;
    const id = confirmDeleteId;
    setDeletingRecord(true);
    setError("");
    try {
      const res = await authedFetch("/api/auth/records", {
        method: "DELETE",
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success)
        throw new Error(json.message || "Could not delete the medical report.");
      setRecords((current) => current.filter((record) => record.id !== id));
      setConfirmDeleteId(null);
      if (json.data.storageCleanupWarning) {
        setError("Report deleted, but the uploaded file could not be removed.");
      }
    } catch (err) {
      setError(err.message || "Could not delete the medical report.");
    } finally {
      setDeletingRecord(false);
    }
  };

  const handleSaveEdit = async (event) => {
    event.preventDefault();
    if (!editingRecord || savingEdit) return;
    setSavingEdit(true);
    setError("");
    try {
      const res = await authedFetch("/api/auth/records", {
        method: "PATCH",
        body: JSON.stringify({
          id: editingRecord.id,
          title: editingRecord.title,
          category: editingRecord.category,
          recordDate: editingRecord.recordDate,
          notes: editingRecord.notes || "",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not update the report.");
      }
      setRecords((curr) =>
        curr.map((r) => (r.id === editingRecord.id ? json.data.record : r)),
      );
      setEditingRecord(null);
    } catch (err) {
      setError(err.message || "Could not update the report.");
    } finally {
      setSavingEdit(false);
    }
  };

  const normalizedQuery = query.trim().toLowerCase();
  const visibleRecords = records.filter((record) => {
    if (categoryFilter !== "All" && record.category !== categoryFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    return `${record.title} ${record.category} ${record.notes}`
      .toLowerCase()
      .includes(normalizedQuery);
  });

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Health records</h1>
            <p className="mt-1 text-sm text-muted">
              Store reports, lab analyses, scans, and prescriptions.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Add medical report"
              className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm"
            >
              <Plus className="size-4" />
              <span className="hidden sm:inline">Add report</span>
            </button>
          )}
        </div>

        {user && isVerifiedDoctor && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("mine")}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
                activeTab === "mine"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "border border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              <FileText className="size-3.5" />
              My Records ({records.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("patients")}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
                activeTab === "patients"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "border border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              <Stethoscope className="size-3.5" />
              My Patients ({doctorPatients.length})
            </button>
          </div>
        )}

        {user && isVerifiedDoctor && activeTab === "patients" && (
          <section className={`${CARD} flex flex-col gap-3 p-5`}>
            <div>
              <h2 className="text-base font-bold">My Patients</h2>
              <p className="mt-0.5 text-xs text-muted">
                Patients who have granted or received your medical records
                access requests.
              </p>
            </div>
            {doctorPatients.length === 0 ? (
              <p className="rounded-2xl border border-border/60 bg-background/60 p-6 text-center text-sm text-muted">
                No patient record grants yet. Request access from any
                patient&apos;s chat or profile.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {doctorPatients.map((patient) => (
                  <div
                    key={patient.patientUid}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background/60 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-foreground">
                        {patient.name}
                      </p>
                      <p className="text-xs text-muted">
                        {patient.username ? `@${patient.username} · ` : ""}
                        Status:{" "}
                        <span className="font-semibold capitalize text-primary">
                          {patient.status}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <DoctorRecordAccessButton
                        patientUid={patient.patientUid}
                        patientName={patient.name}
                        compact
                      />
                      <Link
                        href={`/chat/${encodeURIComponent(patient.patientUid)}`}
                        className="rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent"
                      >
                        Chat
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {user && activeTab === "mine" && (
          <section
            aria-labelledby="records-privacy-heading"
            className={`${CARD} flex flex-col gap-3 p-4`}
          >
            <div className="flex items-start gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Lock className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="records-privacy-heading"
                  className="text-sm font-bold text-foreground"
                >
                  Doctor Access &amp; Privacy
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Your medical reports are stored privately. Only you and
                  verified doctors you explicitly approve can view them.
                </p>
              </div>
            </div>

            {accessRequests.filter(
              (req) => req.status === "pending" || req.status === "approved",
            ).length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
                {accessRequests
                  .filter(
                    (req) =>
                      req.status === "pending" || req.status === "approved",
                  )
                  .map((req) => (
                    <div
                      key={req.doctorUid}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/60 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                          <ShieldCheck className="size-3.5 shrink-0 text-primary" />
                          <span className="truncate">Dr. {req.doctorName}</span>
                          {req.doctorSpecialty && (
                            <span className="truncate font-normal text-muted">
                              · {req.doctorSpecialty}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted">
                          {req.status === "pending"
                            ? "Requested access to view your reports and vitals"
                            : "Has active access to view your reports and vitals"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {req.status === "pending" ? (
                          <>
                            <button
                              type="button"
                              disabled={decidingDoctorUid === req.doctorUid}
                              onClick={() =>
                                handleAccessDecision(req.doctorUid, "approve")
                              }
                              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={decidingDoctorUid === req.doctorUid}
                              onClick={() =>
                                handleAccessDecision(req.doctorUid, "decline")
                              }
                              className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
                            >
                              Decline
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={decidingDoctorUid === req.doctorUid}
                            onClick={() =>
                              handleAccessDecision(req.doctorUid, "revoke")
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-500/20 disabled:opacity-50 dark:text-rose-400"
                          >
                            {decidingDoctorUid === req.doctorUid
                              ? "Revoking…"
                              : "Revoke access"}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}
            {auditLogs.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
                <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Clock className="size-3.5 text-primary" />
                  Recent Doctor Access Log
                </p>
                <ul className="flex flex-col gap-1.5 text-xs text-muted">
                  {auditLogs.slice(0, 6).map((log) => (
                    <li
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-background/60 px-3 py-2"
                    >
                      <span>
                        <strong className="text-foreground">
                          Dr. {log.doctorName}
                        </strong>{" "}
                        viewed{" "}
                        <strong className="text-foreground">
                          {log.recordTitle}
                        </strong>
                      </span>
                      <span className="text-[11px] tabular-nums">
                        {log.at
                          ? new Date(log.at).toLocaleString(undefined, {
                              dateStyle: "short",
                              timeStyle: "short",
                            })
                          : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-600"
          >
            {error}
          </div>
        )}

        {activeTab === "mine" && (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search reports"
                className="h-12 w-full rounded-full border border-border bg-surface pl-11 pr-4 text-sm outline-none focus:border-primary"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {["All", ...CATEGORIES].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    categoryFilter === cat
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-surface text-muted hover:text-foreground"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </>
        )}

        {activeTab === "patients" ? null : authLoading || loading ? (
          <div className={`${CARD} p-8 text-center text-sm text-muted`}>
            Loading medical records…
          </div>
        ) : !user ? (
          <div className={`${CARD} p-8 text-center`}>
            <h2 className="font-bold">Sign in to view your health records</h2>
            <p className="mt-2 text-sm text-muted">
              Your medical reports are private to your account.
            </p>
            <Link
              href="/login"
              className="mt-5 inline-flex rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
            >
              Sign in
            </Link>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className={`${CARD} p-8 text-center text-sm text-red-600`}
          >
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => loadRecords()}
              className="mt-4 font-semibold underline"
            >
              Try again
            </button>
          </div>
        ) : visibleRecords.length === 0 ? (
          <div className={`${CARD} p-8 text-center`}>
            <div className="mx-auto grid size-14 place-items-center rounded-full bg-primary/10 text-primary">
              <FileText className="size-6" />
            </div>
            <h2 className="mt-4 font-bold">
              {normalizedQuery ? "No matching reports" : "No records uploaded"}
            </h2>
            <p className="mt-2 text-sm text-muted">
              {normalizedQuery
                ? "Try a different title or category."
                : "Upload your first report to keep it organized."}
            </p>
            {!normalizedQuery && (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="mt-5 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
              >
                Upload report
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleRecords.map((record) => (
              <article
                key={record.id}
                className={`${CARD} flex min-w-0 flex-col gap-3 p-5`}
              >
                <div className="flex items-start gap-3">
                  <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <FileText className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-bold">{record.title}</h2>
                    <p className="text-xs font-semibold text-primary">
                      {record.category}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingRecord({
                          id: record.id,
                          title: record.title || "",
                          category: record.category || "Lab analysis",
                          recordDate: record.recordDate || today,
                          notes: record.notes || "",
                        })
                      }
                      aria-label={`Edit ${record.title}`}
                      className="rounded-lg p-2 text-muted hover:bg-accent hover:text-foreground"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(record.id)}
                      aria-label={`Delete ${record.title}`}
                      className="rounded-lg p-2 text-muted hover:bg-red-500/10 hover:text-red-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-muted">
                  Report date: {record.recordDate}
                  {record.media?.size
                    ? ` · ${formatSize(record.media.size)}`
                    : ""}
                </p>
                {record.notes && (
                  <p className="line-clamp-3 text-sm leading-6 text-muted">
                    {record.notes}
                  </p>
                )}
                {(record.media?.key || record.media?.publicUrl) && (
                  <button
                    type="button"
                    disabled={openingId === record.id}
                    onClick={() => handleOpenRecord(record)}
                    className="mt-auto flex h-10 items-center justify-center rounded-xl border border-border text-sm font-semibold text-primary hover:bg-accent disabled:opacity-50"
                  >
                    {openingId === record.id
                      ? "Opening…"
                      : "View / download"}
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </main>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <button
            type="button"
            onClick={closeForm}
            disabled={saving}
            aria-label="Close upload dialog"
            className="absolute inset-0 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="upload-record-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="upload-record-title" className="text-lg font-bold">
                Add medical report
              </h2>
              <button
                type="button"
                onClick={closeForm}
                disabled={saving}
                aria-label="Close"
                className="rounded-lg p-2 text-muted hover:bg-accent"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
              {error && (
                <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600">
                  {error}
                </p>
              )}
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                Report title *
                <input
                  value={form.title}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      title: event.target.value,
                    }))
                  }
                  maxLength={100}
                  placeholder="e.g. Complete blood count"
                  className="h-12 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                  Category *
                  <select
                    value={form.category}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        category: event.target.value,
                      }))
                    }
                    className="h-12 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                  >
                    {CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                  Report date *
                  <input
                    type="date"
                    value={form.recordDate}
                    max={today || undefined}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        recordDate: event.target.value,
                      }))
                    }
                    className="h-12 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                Notes
                <textarea
                  value={form.notes}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  maxLength={500}
                  rows={3}
                  placeholder="Optional notes about this report"
                  className="resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                />
              </label>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={saving}
                className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/40 bg-primary/5 px-4 py-5 text-sm font-semibold text-primary"
              >
                <Upload className="size-6" />
                {file ? (
                  <span className="max-w-full truncate text-foreground">
                    {file.name} · {formatSize(file.size)}
                  </span>
                ) : (
                  "Choose PDF or image"
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              {saving && uploadProgress > 0 && uploadProgress < 100 && (
                <p className="text-xs text-muted">
                  Uploading: {uploadProgress}%
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="h-12 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? "Saving report…" : "Save report"}
              </button>
            </form>
          </div>
        </div>
      )}

      {editingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => !savingEdit && setEditingRecord(null)}
            aria-label="Close edit dialog"
            className="absolute inset-0 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-record-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="edit-record-title" className="text-lg font-bold">
                Edit report details
              </h2>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditingRecord(null)}
                aria-label="Close"
                className="rounded-lg p-2 text-muted hover:bg-accent"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="mt-5 flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                Report title *
                <input
                  value={editingRecord.title}
                  onChange={(e) =>
                    setEditingRecord((c) => ({ ...c, title: e.target.value }))
                  }
                  maxLength={100}
                  required
                  className="h-12 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                  Category *
                  <select
                    value={editingRecord.category}
                    onChange={(e) =>
                      setEditingRecord((c) => ({
                        ...c,
                        category: e.target.value,
                      }))
                    }
                    className="h-12 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                  >
                    {CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                  Report date *
                  <input
                    type="date"
                    value={editingRecord.recordDate}
                    max={today || undefined}
                    onChange={(e) =>
                      setEditingRecord((c) => ({
                        ...c,
                        recordDate: e.target.value,
                      }))
                    }
                    required
                    className="h-12 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
                Notes
                <textarea
                  value={editingRecord.notes}
                  onChange={(e) =>
                    setEditingRecord((c) => ({ ...c, notes: e.target.value }))
                  }
                  maxLength={500}
                  rows={3}
                  className="resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                />
              </label>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-12 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
              >
                {savingEdit ? "Saving…" : "Save changes"}
              </button>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        title="Delete medical report"
        message="Are you sure you want to permanently delete this medical report? This action cannot be undone."
        confirmLabel="Delete report"
        busy={deletingRecord}
        onConfirm={confirmDeleteRecord}
        onCancel={() => setConfirmDeleteId(null)}
      />

      <BottomNav />
    </div>
  );
}
