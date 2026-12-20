"use client";

import {
  ArrowLeft,
  Check,
  CheckCheck,
  CornerUpLeft,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Maximize2,
  Mic,
  MoreVertical,
  Paperclip,
  Pause,
  Phone,
  Play,
  Send,
  Share2,
  ShieldCheck,
  StopCircle,
  Video,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCall } from "@/app/_components/calls/CallProvider";
import DoctorRecordAccessButton from "@/app/_components/records/DoctorRecordAccessButton";
import ThemeToggle from "@/app/theme-toggle";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { uploadToStorage } from "@/lib/client/upload";

const MAX_CHAT_ATTACHMENT_SIZE = 25 * 1024 * 1024;
const MAX_CHAT_VIDEO_SIZE = 200 * 1024 * 1024;

function formatMessageTime(timestamp) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  return date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatMessageDate(timestamp) {
  if (!timestamp) return "Today";
  const date = new Date(timestamp);
  const now = new Date();
  const diffDays = Math.floor((now - date) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function formatFileSize(size) {
  if (!Number.isFinite(size) || size <= 0) return "";
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getMessagePreview(message) {
  if (message.text) return message.text;
  if (message.sharedPost) return "Shared a post";
  if (message.media?.kind === "image") return "Photo";
  if (message.media?.kind === "pdf")
    return message.media.name || "PDF document";
  if (message.media?.kind === "video") return message.media.name || "Video";
  if (message.media?.kind === "audio") return "Voice message";
  return "";
}

function formatAudioTime(time) {
  const seconds = Number.isFinite(time) ? Math.max(0, Math.floor(time)) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function ChatImage({ media }) {
  const [isOpen, setIsOpen] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={`View image: ${media.name || "Photo"}`}
        className="group relative mb-2 block aspect-[4/3] w-full max-w-[320px] overflow-hidden rounded-2xl bg-black/10 text-left shadow-sm"
      >
        <Image
          src={media.publicUrl}
          alt={media.name || "Shared image"}
          fill
          unoptimized
          sizes="320px"
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <span className="absolute inset-0 flex items-end justify-between bg-gradient-to-t from-black/60 via-transparent to-transparent p-3 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="max-w-[85%] truncate text-xs font-medium">
            {media.name || "Photo"}
          </span>
          <Maximize2 size={17} aria-hidden="true" />
        </span>
      </button>

      <dialog
        ref={dialogRef}
        aria-label={`Image preview: ${media.name || "Photo"}`}
        onCancel={() => setIsOpen(false)}
        onClose={() => setIsOpen(false)}
        className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-none border-0 bg-transparent p-0 text-white backdrop:bg-black/80 backdrop:backdrop-blur-sm"
      >
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          aria-label="Close image preview"
          className="absolute inset-0 cursor-default border-0 bg-transparent p-0"
        />
        <div className="relative z-10 mx-auto flex h-full max-h-[94dvh] w-full max-w-6xl flex-col p-3 sm:p-6">
          <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {media.name || "Photo"}
              </p>
              <p className="text-xs text-white/65">
                {formatFileSize(media.size)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close image preview"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
            >
              <X size={20} />
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            <Image
              src={media.publicUrl}
              alt={media.name || "Shared image"}
              fill
              unoptimized
              sizes="100vw"
              className="object-contain"
            />
          </div>
        </div>
      </dialog>
    </>
  );
}

function ChatAudioPlayer({ media, isMe }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playError, setPlayError] = useState("");
  const name = media.name?.startsWith("voice-message-")
    ? "Voice message"
    : media.name || "Audio message";

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (audio.paused) {
      if (audio.ended) audio.currentTime = 0;
      try {
        await audio.play();
        setPlayError("");
      } catch {
        setPlayError("Couldn't play this audio. Please try again.");
      }
    } else {
      audio.pause();
    }
  };

  return (
    <div
      className={`mb-2 flex w-full max-w-[320px] items-center gap-3 rounded-2xl border p-3 shadow-sm ${
        isMe
          ? "border-white/20 bg-black/10"
          : "border-border/60 bg-background/85"
      }`}
    >
      <button
        type="button"
        onClick={togglePlayback}
        aria-label={playing ? "Pause audio message" : "Play audio message"}
        className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm transition hover:scale-105"
      >
        {playing ? (
          <Pause size={17} fill="currentColor" />
        ) : (
          <Play size={17} fill="currentColor" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold">{name}</span>
          <span className="shrink-0 text-[10px] tabular-nums opacity-70">
            {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
          </span>
        </div>
        <input
          type="range"
          min="0"
          max={duration || 1}
          step="0.1"
          value={Math.min(currentTime, duration || 0)}
          aria-label="Audio position"
          disabled={!duration}
          onChange={(event) => {
            if (audioRef.current) {
              audioRef.current.currentTime = Number(event.target.value);
            }
          }}
          className="h-1.5 w-full cursor-pointer accent-primary disabled:cursor-default"
        />
        {playError && (
          <p role="alert" className="mt-1 text-[10px] text-rose-500">
            {playError}
          </p>
        )}
      </div>

      {/* biome-ignore lint/a11y/useMediaCaption: Audio messages do not include caption tracks. */}
      <audio
        ref={audioRef}
        src={media.publicUrl}
        preload="metadata"
        className="hidden"
        onLoadedMetadata={(event) =>
          setDuration(
            Number.isFinite(event.currentTarget.duration)
              ? event.currentTarget.duration
              : 0,
          )
        }
        onDurationChange={(event) =>
          setDuration(
            Number.isFinite(event.currentTarget.duration)
              ? event.currentTarget.duration
              : 0,
          )
        }
        onTimeUpdate={(event) =>
          setCurrentTime(event.currentTarget.currentTime)
        }
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setPlayError("Couldn't load this audio.");
        }}
      />
    </div>
  );
}

function ChatMedia({ media, isMe }) {
  if (media.provider === "bunny" && media.kind === "video") {
    return (
      <div className="mb-2 w-full max-w-[320px] overflow-hidden rounded-2xl border border-white/10 bg-black shadow-md">
        <div className="relative aspect-video w-full bg-black">
          <iframe
            src={media.embedUrl}
            title={media.name || "Shared video"}
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            loading="lazy"
            referrerPolicy="origin"
            className="absolute inset-0 size-full border-0"
          />
        </div>
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-white">
          <span className="min-w-0 truncate text-xs font-semibold">
            {media.name || "Video"}
          </span>
          <span className="shrink-0 text-[10px] text-white/65">
            {formatFileSize(media.size)}
          </span>
        </div>
      </div>
    );
  }

  if (media.kind === "image") {
    return <ChatImage media={media} />;
  }

  if (media.kind === "audio") {
    return <ChatAudioPlayer media={media} isMe={isMe} />;
  }

  if (media.kind === "pdf") {
    return (
      <a
        href={media.publicUrl}
        target="_blank"
        rel="noreferrer"
        className="mb-2 flex w-[min(100%,300px)] items-center gap-3 rounded-xl border border-border/60 bg-background/70 p-3 transition hover:bg-background"
      >
        <FileText size={22} className="shrink-0 text-primary" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">
            {media.name || "PDF document"}
          </span>
          <span className="block text-xs opacity-70">
            PDF · {formatFileSize(media.size)} · Open
          </span>
        </span>
      </a>
    );
  }

  return null;
}

// ─── Avatar ───────────────────────────────────────────────────────────────────
function Avatar({ name, photo, size = "size-9" }) {
  const initials = (name || "?")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={`relative shrink-0 overflow-hidden ${size}`}>
      {photo ? (
        <Image
          src={photo}
          alt={name || "Avatar"}
          fill
          unoptimized
          sizes="36px"
          className="rounded-full object-cover"
        />
      ) : (
        <div className="grid size-full place-items-center rounded-full bg-primary/15 text-xs font-bold text-primary">
          {initials}
        </div>
      )}
    </div>
  );
}

// ─── Status tick ──────────────────────────────────────────────────────────────
function StatusTick({ seen }) {
  if (seen) {
    return (
      <CheckCheck
        size={14}
        className="text-primary-foreground"
        title="Seen"
      />
    );
  }
  return (
    <Check size={14} className="text-primary-foreground/60" title="Sent" />
  );
}

// ─── Message bubble ───────────────────────────────────────────────────────────
function MessageBubble({ msg, isMe, peerName, peerAvatar, onReply }) {
  const timeStr = formatMessageTime(msg.time);

  return (
    <div
      className={`group relative flex items-end gap-2.5 ${
        isMe ? "flex-row-reverse" : ""
      }`}
    >
      {!isMe && <Avatar name={peerName} photo={peerAvatar} size="size-7" />}

      <div
        className={`relative flex flex-col rounded-2xl px-4 py-2.5 shadow-sm transition-all ${
          isMe
            ? "rounded-br-sm bg-primary text-primary-foreground"
            : "rounded-bl-sm bg-surface text-foreground border border-border/40"
        }`}
        style={{ maxWidth: 340 }}
      >
        {/* Reply quote banner if this message is replying to another */}
        {msg.reply && (
          <div
            className={`mb-2 rounded-lg border-l-2 py-1 px-2.5 text-xs ${
              isMe
                ? "border-primary-foreground/50 bg-primary-foreground/10 text-primary-foreground"
                : "border-primary bg-primary/10 text-muted"
            }`}
          >
            <p className="font-bold text-[11px] opacity-90">
              {(isMe
                ? msg.reply.senderId === msg.senderId
                : msg.reply.senderId !== msg.senderId)
                ? "You"
                : peerName}
            </p>
            <p className="truncate text-[11px] italic opacity-80">
              {msg.reply.text}
            </p>
          </div>
        )}

        {msg.sharedPost ? (
          <Link
            href={`/posts/${encodeURIComponent(msg.sharedPost.uid)}/${encodeURIComponent(msg.sharedPost.postId)}`}
            className={`flex min-w-48 items-center gap-3 rounded-xl border p-3 transition hover:opacity-80 ${
              isMe
                ? "border-white/20 bg-white/10"
                : "border-border bg-background"
            }`}
          >
            <Share2 size={18} className="shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Shared a post</span>
              <span className="block text-xs opacity-75">
                View post on Vitality
              </span>
            </span>
          </Link>
        ) : null}

        {msg.media && <ChatMedia media={msg.media} isMe={isMe} />}

        {msg.text && !msg.sharedPost && (
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {msg.text}
          </p>
        )}

        {/* Footer: time + seen ticks */}
        <div
          className={`mt-1 flex items-center justify-end gap-1 text-[11px] ${
            isMe ? "text-primary-foreground/75" : "text-muted"
          }`}
        >
          <span>{timeStr}</span>
          {isMe && <StatusTick seen={msg.seen} />}
        </div>
      </div>

      {/* Quick Reply Action Button (reachable on mobile touch and desktop hover) */}
      <button
        type="button"
        onClick={() => onReply(msg)}
        title="Reply"
        aria-label="Reply to message"
        className={`opacity-70 transition-opacity hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 grid size-7 place-items-center rounded-full bg-surface border border-border text-muted hover:text-foreground shadow-sm ${
          isMe ? "order-first" : ""
        }`}
      >
        <CornerUpLeft size={13} />
      </button>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function ConversationView({ conversationId }) {
  const { userData, loading: authLoading } = useApp();
  const { call: activeCall, startCall, starting: startingCall } = useCall();
  const router = useRouter();
  const currentUid = userData?.uid;

  const [peer, setPeer] = useState({
    name: "Loading...",
    avatar: "",
    specialty: null,
    type: "user",
    online: false,
  });
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [replyingTo, setReplyingTo] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [sendError, setSendError] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [resumeVideoId, setResumeVideoId] = useState(null);

  const textareaRef = useRef(null);
  const bottomRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const recordingChunksRef = useRef([]);
  const uploadAbortControllerRef = useRef(null);
  const isInitialLoad = useRef(true);
  const sendingRef = useRef(false);

  useEffect(() => {
    if (!isRecording) return undefined;
    const intervalId = setInterval(
      () => setRecordingSeconds((seconds) => seconds + 1),
      1000,
    );
    return () => clearInterval(intervalId);
  }, [isRecording]);

  useEffect(
    () => () => {
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== "inactive") recorder.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
      uploadAbortControllerRef.current?.abort();
    },
    [],
  );

  const handleSelectFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const allowedVideoTypes = ["video/mp4", "video/quicktime", "video/webm"];
    const allowedAttachmentTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
      "audio/aac",
      "audio/mpeg",
      "audio/mp4",
      "audio/ogg",
      "audio/wav",
      "audio/webm",
    ];
    const isVideo = allowedVideoTypes.includes(file.type);
    if (!isVideo && !allowedAttachmentTypes.includes(file.type)) {
      setSendError("Choose an image, PDF, audio file, or supported video.");
      return;
    }

    const maxSize = isVideo ? MAX_CHAT_VIDEO_SIZE : MAX_CHAT_ATTACHMENT_SIZE;
    if (file.size > maxSize) {
      setSendError(
        `This file is too large. The limit is ${isVideo ? "200" : "25"} MB.`,
      );
      return;
    }

    setSendError("");
    setSelectedFile(file);
    setResumeVideoId(null);
  };

  const startVoiceRecording = async () => {
    setSendError("");
    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setSendError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      recordingChunksRef.current = [];
      const supportedTypes = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const mimeType =
        typeof MediaRecorder.isTypeSupported === "function"
          ? supportedTypes.find((type) => MediaRecorder.isTypeSupported(type))
          : undefined;
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      mediaRecorderRef.current = recorder;
      let recordedBytes = 0;

      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        recordingChunksRef.current.push(event.data);
        recordedBytes += event.data.size;
        if (
          recordedBytes > MAX_CHAT_ATTACHMENT_SIZE &&
          recorder.state === "recording"
        ) {
          setSendError("Recording reached the 25 MB limit and was stopped.");
          recorder.stop();
        }
      };

      recorder.onerror = () => {
        setSendError("The voice recording failed. Please try again.");
      };

      recorder.onstop = () => {
        const blob = new Blob(recordingChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        const normalizedType = blob.type.split(";")[0].toLowerCase();
        const extension =
          normalizedType === "audio/mp4"
            ? "m4a"
            : normalizedType === "audio/ogg"
              ? "ogg"
              : "webm";

        if (!blob.size) {
          setSendError("No audio was recorded. Please try again.");
        } else if (blob.size > MAX_CHAT_ATTACHMENT_SIZE) {
          setSendError("Recording is larger than the 25 MB attachment limit.");
        } else if (
          !["audio/mp4", "audio/ogg", "audio/webm"].includes(normalizedType)
        ) {
          setSendError("This browser produced an unsupported audio format.");
        } else {
          setSelectedFile(
            new File([blob], `voice-message-${Date.now()}.${extension}`, {
              type: normalizedType,
            }),
          );
          setResumeVideoId(null);
        }

        mediaStreamRef.current?.getTracks().forEach((track) => {
          track.stop();
        });
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingSeconds(0);
      };

      recorder.start(250);
      setIsRecording(true);
    } catch (error) {
      mediaStreamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      setIsRecording(false);
      setSendError(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Allow microphone access to record a voice message."
          : "Couldn't start recording. Please check your microphone.",
      );
    }
  };

  const stopVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const clearSelectedFile = () => {
    if (sending) return;
    setSelectedFile(null);
    setResumeVideoId(null);
    setUploadProgress(0);
    setSendError("");
  };

  const pollInFlightRef = useRef(false);

  // Load conversation data
  const fetchConversation = useCallback(
    async (isPolling = false) => {
      if (!conversationId || !currentUid) return;
      // Never let background polling overlap or clobber messages while a send is in-flight
      if (isPolling && (sendingRef.current || pollInFlightRef.current)) return;

      pollInFlightRef.current = true;
      try {
        const res = await authedFetch(`/api/chat/${conversationId}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (json.code === "SELF_CHAT") router.replace("/chat");
          else if (!isPolling) {
            setSendError(json.message || "Could not load conversation.");
          }
          return;
        }
        if (json.success && json.data) {
          if (json.data.peer) {
            setPeer(json.data.peer);
          }
          if (Array.isArray(json.data.messages)) {
            if (!isPolling) {
              setHasMore(Boolean(json.data.hasMore));
            }
            setMessages((prev) => {
              const serverMsgs = json.data.messages;
              const serverById = new Map(serverMsgs.map((m) => [m.id, m]));
              const oldestServerTime = serverMsgs[0]?.time ?? Infinity;

              // Preserve older paginated messages that precede the newest server window
              const olderLoaded = prev.filter(
                (m) =>
                  !String(m.id).startsWith("opt-") &&
                  !serverById.has(m.id) &&
                  (m.time || 0) < oldestServerTime,
              );

              // Retain any optimistic messages that haven't shown up in server messages yet
              const pendingOpt = prev.filter(
                (m) =>
                  String(m.id).startsWith("opt-") &&
                  !serverMsgs.some(
                    (srv) =>
                      srv.senderId === m.senderId &&
                      srv.text === m.text &&
                      Math.abs(srv.time - m.time) < 30000,
                  ),
              );

              const merged = [...olderLoaded, ...serverMsgs, ...pendingOpt];

              // Avoid re-renders if messages haven't changed
              if (
                prev.length === merged.length &&
                prev.every(
                  (item, index) =>
                    item.id === merged[index].id &&
                    item.seen === merged[index].seen,
                )
              ) {
                return prev;
              }
              return merged;
            });

            if (isInitialLoad.current) {
              isInitialLoad.current = false;
              setTimeout(() => {
                bottomRef.current?.scrollIntoView({ behavior: "smooth" });
              }, 100);
            }
          }
        }
      } catch (err) {
        console.error("Failed to load conversation:", err);
      } finally {
        pollInFlightRef.current = false;
        if (!isPolling) setLoading(false);
      }
    },
    [conversationId, currentUid, router],
  );

  const loadOlderMessages = async () => {
    if (!conversationId || !currentUid || loadingOlder || !hasMore) return;
    const oldest = messages.find((m) => !String(m.id).startsWith("opt-"));
    if (!oldest?.time) return;

    setLoadingOlder(true);
    try {
      const res = await authedFetch(
        `/api/chat/${encodeURIComponent(conversationId)}?limit=50&before=${encodeURIComponent(String(oldest.time))}`,
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && Array.isArray(json.data?.messages)) {
        setHasMore(Boolean(json.data.hasMore));
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueOlder = json.data.messages.filter(
            (m) => !existingIds.has(m.id),
          );
          return [...uniqueOlder, ...prev];
        });
      }
    } catch (err) {
      console.error("Failed to load older messages:", err);
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    if (!currentUid) {
      setLoading(false);
      return;
    }
    fetchConversation(false);

    // Live polling every 2.5 seconds
    const interval = setInterval(() => {
      fetchConversation(true);
    }, 2500);

    return () => clearInterval(interval);
  }, [authLoading, currentUid, fetchConversation]);

  // Send message handler
  const handleSend = async () => {
    const cleanText = input.trim().slice(0, 200);
    const file = selectedFile;
    if ((!cleanText && !file) || sending || isRecording) return;

    const replyPayload = replyingTo
      ? {
          messageId: replyingTo.id || replyingTo.messageId,
          text: getMessagePreview(replyingTo),
          senderId: replyingTo.senderId,
        }
      : null;

    const optimisticId = file ? null : `opt-${Date.now()}`;

    sendingRef.current = true;
    setSending(true);
    setSendError("");
    if (optimisticId) {
      setMessages((prev) => [
        ...prev,
        {
          id: optimisticId,
          messageId: optimisticId,
          senderId: currentUid,
          time: Date.now(),
          text: cleanText,
          seen: false,
          reply: replyPayload,
        },
      ]);
      setInput("");
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      setReplyingTo(null);
      setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 50);
    }

    try {
      let media = null;
      if (file) {
        const kind = file.type.startsWith("video/")
          ? "chat-video"
          : "chat-media";
        const controller = new AbortController();
        uploadAbortControllerRef.current = controller;
        setUploadingMedia(true);
        setUploadProgress(0);

        const uploaded = await uploadToStorage({
          kind,
          file,
          resumeVideoId: kind === "chat-video" ? resumeVideoId : undefined,
          signal: controller.signal,
          onProgress: setUploadProgress,
          onUploadPrepared: (upload) => {
            if (upload.provider === "bunny") setResumeVideoId(upload.videoId);
          },
        });

        media = {
          ...uploaded,
          kind:
            kind === "chat-video"
              ? "video"
              : file.type.startsWith("image/")
                ? "image"
                : file.type === "application/pdf"
                  ? "pdf"
                  : "audio",
          mimeType: file.type,
          name: file.name,
          size: file.size,
        };
        if (uploaded.provider === "bunny") {
          setResumeVideoId(uploaded.videoId);
        }
        setUploadingMedia(false);
        uploadAbortControllerRef.current = null;
      }

      const res = await authedFetch(`/api/chat/${conversationId}`, {
        method: "POST",
        body: JSON.stringify({
          text: cleanText,
          reply: replyPayload,
          ...(media ? { media } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success || !json.data?.message) {
        throw new Error(json.message || "Failed to send message.");
      }

      const savedMessage = json.data.message;
      setMessages((prev) => {
        if (
          optimisticId &&
          prev.some((message) => message.id === optimisticId)
        ) {
          return prev.map((message) =>
            message.id === optimisticId ? savedMessage : message,
          );
        }
        if (prev.some((message) => message.id === savedMessage.id)) return prev;
        return [...prev, savedMessage];
      });

      if (file) {
        setSelectedFile(null);
        setResumeVideoId(null);
        setInput("");
      }
      setReplyingTo(null);
      setUploadProgress(0);
      setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 50);
    } catch (error) {
      if (optimisticId) {
        setMessages((prev) =>
          prev.filter((message) => message.id !== optimisticId),
        );
        setInput(cleanText);
        setReplyingTo(replyingTo);
      }
      setSendError(
        error?.name === "AbortError"
          ? "Upload cancelled. You can try again."
          : error instanceof Error
            ? error.message
            : "Network error while sending message.",
      );
    } finally {
      setUploadingMedia(false);
      uploadAbortControllerRef.current = null;
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleStartCall = async (mode) => {
    setSendError("");
    try {
      await startCall({
        peerUid: peer.uid || conversationId,
        peerName: peer.name,
        peerAvatar: peer.avatar,
        mode,
      });
    } catch (error) {
      setSendError(error.message || "Could not start the call.");
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-background font-brand text-foreground antialiased">
      {/* ── Conversation header ── */}
      <header className="z-30 shrink-0 border-b border-border/50 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-3 py-3 sm:gap-3 sm:px-6">
          <Link
            href="/chat"
            aria-label="Back to chats"
            className="grid size-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground"
          >
            <ArrowLeft size={20} />
          </Link>

          <Avatar name={peer.name} photo={peer.avatar} size="size-9 sm:size-10" />

          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate text-sm font-bold text-foreground">
              <span className="truncate">{peer.name}</span>
              {peer.verified && (
                <ShieldCheck
                  size={15}
                  className="shrink-0 text-primary"
                  aria-label="Verified account"
                  title="Verified account"
                />
              )}
            </p>
            <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold">
              {peer.online ? (
                <>
                  <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                  <span className="text-emerald-500">ONLINE</span>
                </>
              ) : (
                <span className="truncate text-muted">
                  {peer.specialty || "Member"}
                </span>
              )}
              {peer.username && (
                <span className="hidden truncate text-muted sm:inline">
                  · @{peer.username}
                </span>
              )}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {peer.uid && (
              <>
                <DoctorRecordAccessButton
                  patientUid={peer.uid}
                  patientName={peer.name}
                  compact
                />
                <button
                  type="button"
                  onClick={() => handleStartCall("audio")}
                  disabled={Boolean(activeCall) || startingCall}
                  aria-label="Start audio call"
                  title="Audio call"
                  className="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Phone size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall("video")}
                  disabled={Boolean(activeCall) || startingCall}
                  aria-label="Start video call"
                  title="Video call"
                  className="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Video size={18} />
                </button>
              </>
            )}
            <div className="hidden sm:block">
              <ThemeToggle showLabel={false} />
            </div>
            {peer.uid && (
              <Link
                href={`/profile/${encodeURIComponent(peer.uid)}`}
                aria-label={`View ${peer.name}'s profile`}
                title="View Profile"
                className="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground"
              >
                <MoreVertical size={18} />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* ── Messages area ── */}
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-muted gap-2 text-sm">
              <span className="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <span>Loading conversation...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center gap-2">
              <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                <Send size={20} />
              </div>
              <h3 className="text-base font-bold text-foreground">
                Start the conversation
              </h3>
              <p className="max-w-xs text-xs text-muted">
                Say hello to {peer.name}. Messages are encrypted and stored
                securely on Vitality.
              </p>
            </div>
          ) : (
            <>
              {hasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={loadOlderMessages}
                    disabled={loadingOlder}
                    className="rounded-full border border-border bg-surface px-4 py-1.5 text-xs font-semibold text-foreground transition hover:bg-accent disabled:opacity-50"
                  >
                    {loadingOlder ? "Loading older…" : "Load older messages"}
                  </button>
                </div>
              )}

              {messages.map((msg, index) => {
                const isMe = msg.senderId === currentUid;
                const currentDay = formatMessageDate(msg.time);
                const prevDay =
                  index > 0 ? formatMessageDate(messages[index - 1]?.time) : "";
                const showDateDivider = currentDay && currentDay !== prevDay;
                return (
                  <div key={msg.id || msg.messageId} className="flex flex-col gap-3">
                    {showDateDivider && (
                      <div className="flex items-center justify-center">
                        <span className="rounded-full bg-accent px-4 py-1 text-[11px] font-semibold text-muted">
                          {currentDay}
                        </span>
                      </div>
                    )}
                    <MessageBubble
                      msg={msg}
                      isMe={isMe}
                      peerName={peer.name}
                      peerAvatar={peer.avatar}
                      onReply={(m) => setReplyingTo(m)}
                    />
                  </div>
                );
              })}
            </>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* ── Input bar ── */}
      <footer className="shrink-0 border-t border-border/50 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-3xl flex-col px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf,audio/aac,audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/webm,video/mp4,video/quicktime,video/webm"
            onChange={handleSelectFile}
            className="hidden"
          />

          {/* Replying banner */}
          {replyingTo && (
            <div className="mb-2 flex items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-foreground">
              <div className="flex items-center gap-2 truncate">
                <CornerUpLeft size={13} className="text-primary shrink-0" />
                <span className="font-semibold text-primary shrink-0">
                  Replying to:
                </span>
                <span className="truncate italic text-muted">
                  {getMessagePreview(replyingTo)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                className="ml-2 text-muted hover:text-foreground"
                title="Cancel reply"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {selectedFile && (
            <div className="mb-2 flex items-center gap-3 rounded-xl border border-border/60 bg-surface px-3 py-2">
              {selectedFile.type.startsWith("image/") ? (
                <ImageIcon size={18} className="shrink-0 text-primary" />
              ) : (
                <FileText size={18} className="shrink-0 text-primary" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold">
                  {selectedFile.name}
                </span>
                <span className="block text-[11px] text-muted">
                  {formatFileSize(selectedFile.size)}
                </span>
              </span>
              {!sending && (
                <button
                  type="button"
                  onClick={clearSelectedFile}
                  aria-label="Remove attachment"
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent hover:text-foreground"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          )}

          {uploadingMedia && selectedFile && (
            <div className="mb-2 rounded-xl border border-border/60 bg-surface px-3 py-2">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-muted">
                  Uploading attachment · {uploadProgress}%
                </span>
                <button
                  type="button"
                  onClick={() => uploadAbortControllerRef.current?.abort()}
                  className="font-semibold text-primary hover:underline"
                >
                  Cancel
                </button>
              </div>
              <div
                className="h-1.5 overflow-hidden rounded-full bg-accent"
                role="progressbar"
                aria-label="Attachment upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadProgress}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {sendError && (
            <p
              role="alert"
              className="mb-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400"
            >
              {sendError}
            </p>
          )}

          <div className="flex items-end gap-2">
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={sending || isRecording}
                aria-label="Attach a file"
                title="Attach an image, PDF, audio, or video"
                className="grid size-10 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground disabled:opacity-40"
              >
                <Paperclip size={19} />
              </button>
              <button
                type="button"
                onClick={isRecording ? stopVoiceRecording : startVoiceRecording}
                disabled={sending || (Boolean(selectedFile) && !isRecording)}
                aria-label={
                  isRecording ? "Stop recording" : "Record a voice message"
                }
                title={
                  isRecording ? "Stop recording" : "Record a voice message"
                }
                className={`grid size-10 place-items-center rounded-xl transition disabled:opacity-40 ${
                  isRecording
                    ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                    : "text-muted hover:bg-accent hover:text-foreground"
                }`}
              >
                {isRecording ? <StopCircle size={19} /> : <Mic size={19} />}
              </button>
            </div>

            {/* Text field */}
            <div className="relative flex-1">
              <textarea
                ref={textareaRef}
                rows={1}
                maxLength={200}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (sendError) setSendError("");
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                }}
                onKeyDown={handleKeyDown}
                placeholder="Write a message..."
                aria-label="Message"
                className="w-full resize-none rounded-2xl border border-border/60 bg-surface py-2.5 pl-4 pr-16 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/40"
                style={{ maxHeight: 120 }}
              />

              {/* Character counter (200 char rule) */}
              <span
                className={`absolute right-3.5 bottom-3 text-[10px] font-bold ${
                  input.length >= 190
                    ? "text-rose-500"
                    : input.length >= 150
                      ? "text-amber-500"
                      : "text-muted/60"
                }`}
              >
                {input.length}/200
              </span>
            </div>

            {/* Send */}
            <button
              type="button"
              onClick={handleSend}
              disabled={
                (!input.trim() && !selectedFile) || sending || isRecording
              }
              aria-label={sending ? "Sending message" : "Send message"}
              className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-md transition hover:opacity-90 disabled:opacity-40"
            >
              {sending ? (
                <LoaderCircle size={17} className="animate-spin" />
              ) : (
                <Send size={16} />
              )}
            </button>
          </div>

          {isRecording && (
            <p className="mt-1.5 pl-20 text-[11px] font-medium text-rose-600 dark:text-rose-400">
              Recording · {Math.floor(recordingSeconds / 60)}:
              {String(recordingSeconds % 60).padStart(2, "0")}
            </p>
          )}
        </div>
      </footer>
    </div>
  );
}
