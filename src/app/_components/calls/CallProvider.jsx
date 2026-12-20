"use client";

import { onValue, ref } from "firebase/database";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
} from "lucide-react";
import Image from "next/image";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useApp } from "@/lib/AppProvider";
import {
  CALL_STATUS,
  getIncomingCallEntries,
  TERMINAL_CALL_STATUSES,
} from "@/lib/calls/call-state";
import { authedFetch } from "@/lib/client/api";
import { startCallTone } from "@/lib/client/call-tone";
import { auth, rtdb } from "@/lib/firebase";
import CallNotificationSetup from "./CallNotificationSetup";

const CallContext = createContext(null);
const STALE_CALL_ERROR_CODES = new Set([
  "CALL_ALREADY_HANDLED",
  "CALL_ALREADY_ACCEPTED",
  "CALL_ALREADY_ENDED",
  "CALL_ENDED",
  "CALL_STATE_CONFLICT",
  "CALL_EXPIRED",
  "CALL_NOT_FOUND",
  "CALL_NOT_ACTIVE",
  "CALL_UPDATE_CONFLICT",
  "CALL_UNAVAILABLE",
  "AUTH_CONTEXT_CHANGED",
]);

async function callRequest(url, options) {
  const response = await authedFetch(url, options);
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.success) {
    const error = new Error(json?.message || "The call request failed.");
    error.code = json?.code;
    throw error;
  }
  return json.data;
}

function clearIncomingCallDeepLink(callId) {
  const url = new URL(window.location.href);
  if (url.searchParams.get("callId") !== callId) return;
  url.searchParams.delete("callId");
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
}

function computeLocalExpiresAt(callData, fallbackMs = 45_000) {
  if (typeof callData?.remainingMs === "number") {
    return Date.now() + Math.max(0, callData.remainingMs);
  }
  if (
    typeof callData?.expiresAt === "number" &&
    typeof callData?.serverNow === "number"
  ) {
    return Date.now() + Math.max(0, callData.expiresAt - callData.serverNow);
  }
  if (typeof callData?.expiresAt === "number") {
    const delta = callData.expiresAt - Date.now();
    // Guard against client/server clock skew exceeding a normal ring window.
    if (delta > 0 && delta <= 120_000) return Date.now() + delta;
  }
  return Date.now() + fallbackMs;
}

function isCallExpiredFromServer(callData) {
  if (typeof callData?.remainingMs === "number") {
    return callData.remainingMs <= 0;
  }
  if (
    typeof callData?.expiresAt === "number" &&
    typeof callData?.serverNow === "number"
  ) {
    return callData.expiresAt <= callData.serverNow;
  }
  return (
    typeof callData?.expiresAt !== "number" ||
    callData.expiresAt <= Date.now()
  );
}

function formatCallDuration(startedAt) {
  if (!startedAt) return "00:00";
  const totalSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(
    totalSeconds % 60,
  ).padStart(2, "0")}`;
}

function CallOverlay({
  call,
  localStream,
  remoteStream,
  callError,
  starting,
  reconnecting,
  canReconnect,
  microphoneEnabled,
  cameraEnabled,
  onAccept,
  onEnd,
  onReconnect,
  onToggleMicrophone,
  onToggleCamera,
}) {
  const dialogRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [duration, setDuration] = useState("00:00");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const isIncoming = call.direction === "incoming" && call.status === "ringing";
  const isVideo = call.mode === "video";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (!dialog.open) {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute("open", "");
      }
    }
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    const element = localVideoRef.current;
    if (!element) return;
    element.srcObject = localStream;
    if (localStream)
      element.play().catch((error) => {
        console.error("Could not start local video preview:", error);
      });
    return () => {
      element.srcObject = null;
    };
  }, [localStream]);

  useEffect(() => {
    const element = isVideo ? remoteVideoRef.current : remoteAudioRef.current;
    if (!element) return;
    element.srcObject = remoteStream;
    if (!remoteStream) return;
    element.play().then(
      () => setPlaybackBlocked(false),
      () => setPlaybackBlocked(true),
    );
    return () => {
      element.srcObject = null;
    };
  }, [isVideo, remoteStream]);

  useEffect(() => {
    if (call.status !== "connected") {
      setDuration("00:00");
      return undefined;
    }
    const startedAt = call.connectedAt || Date.now();
    const updateDuration = () => setDuration(formatCallDuration(startedAt));
    updateDuration();
    const intervalId = setInterval(updateDuration, 1000);
    return () => clearInterval(intervalId);
  }, [call.connectedAt, call.status]);

  return (
    <dialog
      ref={dialogRef}
      aria-label={`${isVideo ? "Video" : "Audio"} call with ${call.peerName}`}
      onCancel={(event) => event.preventDefault()}
      className="fixed inset-0 z-[210] m-0 flex h-dvh max-h-none w-screen max-w-none items-center justify-center border-0 bg-slate-950/95 p-4 text-white backdrop:bg-slate-950/95"
    >
      <div className="relative flex h-full max-h-[900px] w-full max-w-5xl flex-col items-center justify-center overflow-hidden rounded-3xl bg-slate-900">
        {isVideo && remoteStream ? (
          // biome-ignore lint/a11y/useMediaCaption: Live peer-to-peer media does not provide caption tracks.
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <div className="flex flex-col items-center gap-5">
            <div className="relative grid size-32 place-items-center overflow-hidden rounded-full bg-white/10 text-5xl font-bold">
              {call.peerAvatar && !avatarFailed ? (
                <Image
                  src={call.peerAvatar}
                  alt=""
                  fill
                  unoptimized
                  sizes="128px"
                  onError={() => setAvatarFailed(true)}
                  className="object-cover"
                />
              ) : (
                call.peerName?.[0]?.toUpperCase() || <Phone size={40} />
              )}
            </div>
            <div className="text-center">
              <p className="text-xl font-semibold">{call.peerName}</p>
              <p className="mt-2 text-sm text-white/70">
                {call.status === "connected"
                  ? duration
                  : isIncoming
                    ? `Incoming ${isVideo ? "video" : "audio"} call`
                    : call.status === "ringing"
                      ? "Calling..."
                      : "Connecting..."}
              </p>
            </div>
          </div>
        )}

        {isVideo && (
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="absolute right-4 top-4 z-10 aspect-video w-28 rounded-xl border border-white/30 bg-black object-cover shadow-lg sm:right-6 sm:top-6 sm:w-44"
          />
        )}

        {!isVideo && (
          // biome-ignore lint/a11y/useMediaCaption: Live peer-to-peer audio does not provide caption tracks.
          <audio
            ref={remoteAudioRef}
            autoPlay
            onPlay={() => setPlaybackBlocked(false)}
          />
        )}

        <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 to-transparent px-4 pb-8 pt-20">
          <div className="mx-auto flex max-w-xl flex-col items-center gap-4">
            {isVideo && remoteStream && (
              <div className="self-start text-left">
                <p className="text-lg font-semibold">{call.peerName}</p>
                <p className="text-sm text-white/70">
                  {call.status === "connected" ? duration : "Connecting..."}
                </p>
              </div>
            )}

            {playbackBlocked && (
              <button
                type="button"
                onClick={() => {
                  const element = isVideo
                    ? remoteVideoRef.current
                    : remoteAudioRef.current;
                  element?.play().then(
                    () => setPlaybackBlocked(false),
                    (error) =>
                      console.error("Could not enable call audio:", error),
                  );
                }}
                className="rounded-full bg-white/15 px-4 py-2 text-sm hover:bg-white/25"
              >
                Tap to enable call audio
              </button>
            )}

            {callError && (
              <div className="flex flex-col items-center gap-2">
                <p role="alert" className="max-w-md text-center text-sm text-red-200">
                  {callError}
                </p>
                {canReconnect && !isIncoming && (
                  <button
                    type="button"
                    disabled={reconnecting}
                    onClick={onReconnect}
                    className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25 disabled:opacity-50"
                  >
                    <RefreshCw
                      size={14}
                      className={reconnecting ? "animate-spin" : ""}
                    />
                    {reconnecting ? "Reconnecting..." : "Retry connection"}
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-center gap-4">
              {isIncoming ? (
                <>
                  <button
                    type="button"
                    onClick={() => onEnd("declined")}
                    disabled={starting}
                    aria-label="Decline call"
                    className="grid size-14 place-items-center rounded-full bg-red-600 transition hover:bg-red-500 disabled:opacity-50"
                  >
                    <PhoneOff size={22} />
                  </button>
                  <button
                    type="button"
                    onClick={onAccept}
                    disabled={starting}
                    aria-label="Accept call"
                    className="grid size-14 place-items-center rounded-full bg-emerald-600 transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {isVideo ? <Video size={22} /> : <Phone size={22} />}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onToggleMicrophone}
                    aria-label={
                      microphoneEnabled
                        ? "Mute microphone"
                        : "Unmute microphone"
                    }
                    className="grid size-12 place-items-center rounded-full bg-white/15 transition hover:bg-white/25"
                  >
                    {microphoneEnabled ? (
                      <Mic size={20} />
                    ) : (
                      <MicOff size={20} />
                    )}
                  </button>
                  {isVideo && (
                    <button
                      type="button"
                      onClick={onToggleCamera}
                      aria-label={
                        cameraEnabled ? "Turn camera off" : "Turn camera on"
                      }
                      className="grid size-12 place-items-center rounded-full bg-white/15 transition hover:bg-white/25"
                    >
                      {cameraEnabled ? (
                        <Video size={20} />
                      ) : (
                        <VideoOff size={20} />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onEnd(
                        call.status === CALL_STATUS.RINGING &&
                          call.direction === "outgoing"
                          ? CALL_STATUS.CANCELLED
                          : "ended",
                      )
                    }
                    aria-label="End call"
                    className="grid size-14 place-items-center rounded-full bg-red-600 transition hover:bg-red-500"
                  >
                    <PhoneOff size={22} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}

export default function CallProvider({ children }) {
  const { userData } = useApp();
  const uid = userData?.uid;
  const [call, setCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [callError, setCallError] = useState("");
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [starting, setStarting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [canReconnect, setCanReconnect] = useState(false);
  const peerConnectionRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const callIdRef = useRef(null);
  const localCandidateQueueRef = useRef([]);
  const localFlushTimerRef = useRef(null);
  const localFlushInFlightRef = useRef(false);
  const remoteCandidateQueueRef = useRef([]);
  const remoteCandidateIdsRef = useRef(new Set());
  const remoteDescriptionSetRef = useRef(false);
  const remoteDescriptionPendingRef = useRef(false);
  const callSubscriptionsRef = useRef([]);
  const locallyAcceptedCallIdRef = useRef(null);
  const localCandidatesReadyRef = useRef(false);
  const validatingIncomingCallIdsRef = useRef(new Set());
  const endingRef = useRef(false);
  const startInProgressRef = useRef(false);
  const acceptingRef = useRef(false);
  const subscribedUidRef = useRef(null);
  const hasTurnRef = useRef(false);
  const iceRestartAttemptsRef = useRef(0);
  const disconnectTimerRef = useRef(null);
  const handledRenegotiationSeqRef = useRef(0);
  const callDirectionRef = useRef(null);

  const stopCallMedia = useCallback(() => {
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
  }, []);

  const clearCall = useCallback(
    (clearError = true) => {
      for (const unsubscribe of callSubscriptionsRef.current) unsubscribe();
      callSubscriptionsRef.current = [];
      if (localFlushTimerRef.current) {
        clearTimeout(localFlushTimerRef.current);
        localFlushTimerRef.current = null;
      }
      if (disconnectTimerRef.current) {
        clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = null;
      }
      localFlushInFlightRef.current = false;
      stopCallMedia();
      callIdRef.current = null;
      callDirectionRef.current = null;
      localCandidateQueueRef.current = [];
      remoteCandidateQueueRef.current = [];
      remoteCandidateIdsRef.current.clear();
      remoteDescriptionSetRef.current = false;
      remoteDescriptionPendingRef.current = false;
      locallyAcceptedCallIdRef.current = null;
      localCandidatesReadyRef.current = false;
      iceRestartAttemptsRef.current = 0;
      handledRenegotiationSeqRef.current = 0;
      setCall(null);
      setStarting(false);
      setReconnecting(false);
      setCanReconnect(false);
      setMicrophoneEnabled(true);
      setCameraEnabled(true);
      if (clearError) setCallError("");
    },
    [stopCallMedia],
  );

  const sendCallAction = useCallback(async (callId, body) => {
    return callRequest(`/api/chat/calls/${encodeURIComponent(callId)}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }, []);

  const flushLocalCandidates = useCallback(
    async (callId) => {
      localCandidatesReadyRef.current = true;
      if (!callId || localFlushInFlightRef.current) return;
      if (!localCandidateQueueRef.current.length) return;

      localFlushInFlightRef.current = true;
      try {
        while (
          localCandidateQueueRef.current.length > 0 &&
          callIdRef.current === callId &&
          localCandidatesReadyRef.current
        ) {
          const batch = localCandidateQueueRef.current.splice(0, 20);
          try {
            await sendCallAction(callId, {
              action: "candidates",
              candidates: batch,
            });
          } catch (error) {
            if (STALE_CALL_ERROR_CODES.has(error?.code)) break;
            localCandidateQueueRef.current.unshift(...batch);
            console.error("Could not send ICE candidate batch:", error);
            break;
          }
        }
      } finally {
        localFlushInFlightRef.current = false;
      }
    },
    [sendCallAction],
  );

  const scheduleLocalCandidateFlush = useCallback(
    (callId) => {
      if (localFlushTimerRef.current) return;
      localFlushTimerRef.current = setTimeout(() => {
        localFlushTimerRef.current = null;
        flushLocalCandidates(callId).catch(() => {});
      }, 150);
    },
    [flushLocalCandidates],
  );

  const flushRemoteCandidates = useCallback(async () => {
    const connection = peerConnectionRef.current;
    if (!connection || !remoteDescriptionSetRef.current) return;
    const candidates = remoteCandidateQueueRef.current.splice(0);
    for (const candidate of candidates) {
      if (!candidate?.candidate) continue;
      try {
        await connection.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (error) {
        // Ignore individual malformed/mDNS candidates so valid srflx/relay candidates still apply.
        console.warn("Skipping incompatible remote ICE candidate:", error);
      }
    }
  }, []);

  const triggerIceRestart = useCallback(async () => {
    const connection = peerConnectionRef.current;
    const callId = callIdRef.current;
    if (!connection || !callId || connection.signalingState !== "stable") {
      return;
    }
    setReconnecting(true);
    setCanReconnect(false);
    setCallError("Reconnecting call...");
    try {
      if (typeof connection.restartIce === "function") {
        connection.restartIce();
      }
      const offer = await connection.createOffer({ iceRestart: true });
      await connection.setLocalDescription(offer);
      await sendCallAction(callId, {
        action: "reoffer",
        offer: connection.localDescription.toJSON(),
      });
    } catch (error) {
      console.error("ICE restart failed:", error);
      setReconnecting(false);
      setCanReconnect(true);
      setCallError(
        hasTurnRef.current
          ? "The call connection failed. Check your network and try again."
          : "Direct connection failed across these networks. Try switching to Wi-Fi or ask an admin to enable TURN relay.",
      );
    }
  }, [sendCallAction]);

  const createPeerConnection = useCallback(
    (iceServers, stream) => {
      const connection = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 4,
      });
      peerConnectionRef.current = connection;
      stream.getTracks().forEach((track) => {
        connection.addTrack(track, stream);
      });
      connection.onicecandidate = (event) => {
        if (
          peerConnectionRef.current !== connection ||
          !event.candidate?.candidate
        ) {
          return;
        }
        const candidate = event.candidate.toJSON();
        const callId = callIdRef.current;
        localCandidateQueueRef.current.push(candidate);
        if (callId && localCandidatesReadyRef.current) {
          scheduleLocalCandidateFlush(callId);
        }
      };
      connection.ontrack = (event) => {
        const tracks = remoteStreamRef.current
          ? [...remoteStreamRef.current.getTracks()]
          : [];
        const incomingTracks = event.streams?.[0]
          ? event.streams[0].getTracks()
          : [event.track];
        for (const track of incomingTracks) {
          if (track && !tracks.some((existing) => existing.id === track.id)) {
            tracks.push(track);
          }
        }
        // Always wrap in a fresh MediaStream reference so React updates <video>/<audio> when a second track (e.g. video after audio) arrives.
        const nextStream = new MediaStream(tracks);
        remoteStreamRef.current = nextStream;
        setRemoteStream(nextStream);
      };
      const markConnected = () => {
        if (disconnectTimerRef.current) {
          clearTimeout(disconnectTimerRef.current);
          disconnectTimerRef.current = null;
        }
        iceRestartAttemptsRef.current = 0;
        setReconnecting(false);
        setCanReconnect(false);
        setCallError("");
        setCall((current) =>
          current
            ? {
                ...current,
                status: "connected",
                connectedAt: current.connectedAt || Date.now(),
              }
            : current,
        );
      };
      const handleIceFailure = () => {
        if (peerConnectionRef.current !== connection) return;
        if (
          callDirectionRef.current === "outgoing" &&
          iceRestartAttemptsRef.current < 2
        ) {
          iceRestartAttemptsRef.current += 1;
          triggerIceRestart();
          return;
        }
        setReconnecting(false);
        setCanReconnect(true);
        setCallError(
          hasTurnRef.current
            ? "The call connection failed. Check your network and try again."
            : "Direct connection failed across these networks. Try switching to the same Wi-Fi or ask an admin to enable TURN relay.",
        );
      };
      connection.onconnectionstatechange = () => {
        if (connection.connectionState === "connected") {
          markConnected();
        } else if (connection.connectionState === "failed") {
          handleIceFailure();
        }
      };
      connection.oniceconnectionstatechange = () => {
        if (
          connection.iceConnectionState === "connected" ||
          connection.iceConnectionState === "completed"
        ) {
          markConnected();
        } else if (connection.iceConnectionState === "disconnected") {
          if (!disconnectTimerRef.current) {
            disconnectTimerRef.current = setTimeout(() => {
              disconnectTimerRef.current = null;
              if (
                peerConnectionRef.current === connection &&
                connection.iceConnectionState === "disconnected"
              ) {
                handleIceFailure();
              }
            }, 4000);
          }
        } else if (connection.iceConnectionState === "failed") {
          handleIceFailure();
        }
      };
      return connection;
    },
    [scheduleLocalCandidateFlush, triggerIceRestart],
  );

  const endCall = useCallback(
    async (reason = "ended") => {
      const callId = callIdRef.current;
      if (!callId || endingRef.current) {
        if (!callId) clearCall();
        return;
      }
      endingRef.current = true;
      const isSoftTimeout = reason === "missed";
      if (!isSoftTimeout) {
        stopCallMedia();
        localCandidatesReadyRef.current = false;
        setCall((current) =>
          current?.callId === callId
            ? { ...current, status: "ending" }
            : current,
        );
      }
      let shouldClearCall = false;
      try {
        const result = await sendCallAction(callId, { action: "end", reason });
        if (TERMINAL_CALL_STATUSES.has(result.status)) {
          shouldClearCall = true;
        } else if (isSoftTimeout && result.status === CALL_STATUS.ACCEPTED) {
          // Callee answered right as the ring timer fired; stay in the call!
          setCall((current) =>
            current?.callId === callId && current.status === CALL_STATUS.RINGING
              ? { ...current, status: CALL_STATUS.CONNECTING }
              : current,
          );
        } else {
          setCallError(
            "The call is still active on the server. Try ending it again.",
          );
        }
      } catch (error) {
        if (error.code === "CALL_NOT_FOUND") {
          try {
            const result = await sendCallAction(callId, { action: "cleanup" });
            if (
              result.cleaned ||
              ["missing", "unavailable"].includes(result.status)
            ) {
              shouldClearCall = true;
            } else {
              setCallError(
                "The call is still active on the server. Try ending it again.",
              );
            }
          } catch (cleanupError) {
            console.error(
              "Could not remove the stale call notification:",
              cleanupError,
            );
            setCallError(
              cleanupError.message ||
                "Could not remove the stale call notification.",
            );
          }
        } else {
          console.error("Could not signal that the call ended:", error);
          setCallError(error.message || "Could not end the call cleanly.");
        }
      } finally {
        endingRef.current = false;
        if (shouldClearCall) clearCall(false);
      }
    },
    [clearCall, sendCallAction, stopCallMedia],
  );

  const startCall = useCallback(
    async ({ peerUid, peerName, peerAvatar, mode }) => {
      if (!uid) throw new Error("Sign in before starting a call.");
      if (callIdRef.current || startInProgressRef.current) {
        throw new Error("You are already in a call.");
      }
      if (!["audio", "video"].includes(mode)) {
        throw new Error("Choose an audio or video call.");
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("This browser does not support audio or video calls.");
      }

      startInProgressRef.current = true;
      setStarting(true);
      setCallError("");
      try {
        const iceConfig = await callRequest("/api/chat/calls/ice");
        hasTurnRef.current = Boolean(iceConfig.hasTurn);
        callDirectionRef.current = "outgoing";
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video:
            mode === "video"
              ? {
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                  facingMode: "user",
                }
              : false,
        });
        localStreamRef.current = stream;
        setLocalStream(stream);
        setCameraEnabled(mode === "video");
        const connection = createPeerConnection(iceConfig.iceServers, stream);
        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        const result = await callRequest("/api/chat/calls", {
          method: "POST",
          body: JSON.stringify({
            peerUid,
            mode,
            offer: connection.localDescription.toJSON(),
          }),
        });

        callIdRef.current = result.callId;
        setCall({
          callId: result.callId,
          peerUid,
          peerName: result.peer?.name || peerName || "Vitality Member",
          peerAvatar: result.peer?.avatar || peerAvatar || "",
          mode,
          direction: "outgoing",
          status: "ringing",
          createdAt: Date.now(),
          expiresAt: result.expiresAt,
          localExpiresAt: computeLocalExpiresAt(result),
        });
        flushLocalCandidates(result.callId).catch((candidateError) => {
          console.error(
            "Could not flush initial ICE candidates:",
            candidateError,
          );
        });
      } catch (error) {
        const callId = callIdRef.current;
        if (callId) {
          try {
            await sendCallAction(callId, {
              action: "end",
              reason: "cancelled",
            });
          } catch (endError) {
            console.error(
              "Could not cancel the failed outgoing call:",
              endError,
            );
          }
        }
        clearCall(false);
        setCallError(error.message || "Could not start the call.");
        throw error;
      } finally {
        startInProgressRef.current = false;
        setStarting(false);
      }
    },
    [
      clearCall,
      createPeerConnection,
      flushLocalCandidates,
      sendCallAction,
      uid,
    ],
  );

  const acceptCall = useCallback(async () => {
    const pendingCall = call;
    if (
      !pendingCall ||
      pendingCall.direction !== "incoming" ||
      acceptingRef.current
    ) {
      return;
    }
    if (
      !uid ||
      auth.currentUser?.uid !== uid ||
      (pendingCall.calleeUid && pendingCall.calleeUid !== uid)
    ) {
      setCallError(
        "This call belongs to a different signed-in account. Refresh and try again.",
      );
      clearCall(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCallError("This browser does not support audio or video calls.");
      return;
    }

    acceptingRef.current = true;
    setStarting(true);
    setCallError("");
    let answerAttempted = false;
    try {
      const [iceConfig, callData] = await Promise.all([
        callRequest("/api/chat/calls/ice"),
        callRequest(
          `/api/chat/calls/${encodeURIComponent(pendingCall.callId)}`,
        ),
      ]);
      hasTurnRef.current = Boolean(iceConfig.hasTurn);
      callDirectionRef.current = "incoming";
      if (callData.call.calleeUid !== uid) {
        const error = new Error(
          "This call belongs to a different signed-in account.",
        );
        error.code = "AUTH_CONTEXT_CHANGED";
        throw error;
      }
      if (
        callData.call.status !== "ringing" ||
        isCallExpiredFromServer(callData.call)
      ) {
        const error = new Error("This call is no longer available.");
        error.code = "CALL_UNAVAILABLE";
        throw error;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video:
          pendingCall.mode === "video"
            ? {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                facingMode: "user",
              }
            : false,
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCameraEnabled(pendingCall.mode === "video");
      const connection = createPeerConnection(iceConfig.iceServers, stream);
      remoteDescriptionPendingRef.current = true;
      await connection.setRemoteDescription(
        new RTCSessionDescription(callData.call.offer),
      );
      remoteDescriptionSetRef.current = true;
      remoteDescriptionPendingRef.current = false;
      await flushRemoteCandidates();
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      if (auth.currentUser?.uid !== uid) {
        const error = new Error(
          "Your signed-in account changed. Refresh and try again.",
        );
        error.code = "AUTH_CONTEXT_CHANGED";
        throw error;
      }
      answerAttempted = true;
      await sendCallAction(pendingCall.callId, {
        action: "answer",
        answer: connection.localDescription.toJSON(),
      });
      locallyAcceptedCallIdRef.current = pendingCall.callId;
      await flushLocalCandidates(pendingCall.callId);
      setCall((current) =>
        current?.callId === pendingCall.callId
          ? { ...current, status: "connecting" }
          : current,
      );
    } catch (error) {
      if (!STALE_CALL_ERROR_CODES.has(error.code) && !answerAttempted) {
        console.error("Could not accept the call:", error);
        setCallError(error.message || "Could not accept the call.");
        stopCallMedia();
        localCandidateQueueRef.current = [];
        localCandidatesReadyRef.current = false;
        remoteDescriptionSetRef.current = false;
        remoteDescriptionPendingRef.current = false;
        setCall((current) =>
          current?.callId === pendingCall.callId
            ? { ...current, status: CALL_STATUS.RINGING }
            : current,
        );
        return;
      }

      let cleanupResult;
      try {
        cleanupResult = await sendCallAction(pendingCall.callId, {
          action: "cleanup",
        });
      } catch (cleanupError) {
        console.error(
          "Could not verify the incoming call state:",
          cleanupError,
        );
        setCallError(
          cleanupError.message ||
            "Could not verify whether the call is still active.",
        );
        if (answerAttempted) {
          locallyAcceptedCallIdRef.current = pendingCall.callId;
          setCall((current) =>
            current?.callId === pendingCall.callId
              ? { ...current, status: CALL_STATUS.CONNECTING }
              : current,
          );
        } else {
          stopCallMedia();
          localCandidateQueueRef.current = [];
          localCandidatesReadyRef.current = false;
          remoteDescriptionSetRef.current = false;
          remoteDescriptionPendingRef.current = false;
          setCall((current) =>
            current?.callId === pendingCall.callId
              ? { ...current, status: CALL_STATUS.RINGING }
              : current,
          );
        }
        return;
      }

      if (cleanupResult.cleaned) {
        console.info(
          "Incoming call is no longer available; clearing its notification.",
        );
        if (callIdRef.current === pendingCall.callId) clearCall(false);
        return;
      }

      if (cleanupResult.status === CALL_STATUS.RINGING) {
        console.warn(
          "The call is still ringing after an accept request failed.",
        );
        stopCallMedia();
        localCandidateQueueRef.current = [];
        localCandidatesReadyRef.current = false;
        remoteDescriptionSetRef.current = false;
        remoteDescriptionPendingRef.current = false;
        setCallError("The call is still ringing. Try accepting again.");
        setCall((current) =>
          current?.callId === pendingCall.callId
            ? { ...current, status: CALL_STATUS.RINGING }
            : current,
        );
        return;
      }

      if (cleanupResult.status === CALL_STATUS.ACCEPTED) {
        let acceptedByThisAttempt = false;
        if (answerAttempted) {
          try {
            const latest = await callRequest(
              `/api/chat/calls/${encodeURIComponent(pendingCall.callId)}`,
            );
            acceptedByThisAttempt =
              latest.call.answer?.sdp ===
              peerConnectionRef.current?.localDescription?.sdp;
          } catch (verificationError) {
            console.error(
              "Could not verify which device answered the call:",
              verificationError,
            );
          }
        }

        if (acceptedByThisAttempt) {
          locallyAcceptedCallIdRef.current = pendingCall.callId;
          setCall((current) =>
            current?.callId === pendingCall.callId
              ? { ...current, status: CALL_STATUS.CONNECTING }
              : current,
          );
          try {
            await flushLocalCandidates(pendingCall.callId);
            setCallError(error.message || "Connecting to the call…");
          } catch (candidateError) {
            console.error(
              "Could not finish sending local call candidates:",
              candidateError,
            );
            setCallError(
              candidateError.message || "Call connection data is delayed.",
            );
          }
          return;
        }

        setCallError("This call was answered on another device.");
        if (callIdRef.current === pendingCall.callId) clearCall(false);
        return;
      }

      if (
        ["missing", "unavailable"].includes(cleanupResult.status) ||
        TERMINAL_CALL_STATUSES.has(cleanupResult.status)
      ) {
        console.info(
          "Incoming call is no longer available; clearing its notification.",
        );
        if (callIdRef.current === pendingCall.callId) clearCall(false);
        return;
      }

      setCallError(
        error.message || "Could not confirm whether the call is still active.",
      );
      if (answerAttempted) {
        locallyAcceptedCallIdRef.current = pendingCall.callId;
        setCall((current) =>
          current?.callId === pendingCall.callId
            ? { ...current, status: CALL_STATUS.CONNECTING }
            : current,
        );
      } else {
        stopCallMedia();
        localCandidateQueueRef.current = [];
        localCandidatesReadyRef.current = false;
        setCall((current) =>
          current?.callId === pendingCall.callId
            ? { ...current, status: CALL_STATUS.RINGING }
            : current,
        );
      }
    } finally {
      acceptingRef.current = false;
      setStarting(false);
    }
  }, [
    call,
    clearCall,
    createPeerConnection,
    flushLocalCandidates,
    flushRemoteCandidates,
    sendCallAction,
    stopCallMedia,
    uid,
  ]);

  const toggleMicrophone = useCallback(() => {
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    if (!tracks.length) return;
    const enabled = !tracks[0].enabled;
    tracks.forEach((track) => {
      track.enabled = enabled;
    });
    setMicrophoneEnabled(enabled);
  }, []);

  const toggleCamera = useCallback(() => {
    const tracks = localStreamRef.current?.getVideoTracks() || [];
    if (!tracks.length) return;
    const enabled = !tracks[0].enabled;
    tracks.forEach((track) => {
      track.enabled = enabled;
    });
    setCameraEnabled(enabled);
  }, []);

  const loadIncomingCall = useCallback(
    async (
      callId,
      indexEntry = null,
      isActive = () => true,
      verifiedCall = null,
    ) => {
      if (
        !uid ||
        auth.currentUser?.uid !== uid ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(callId) ||
        callIdRef.current ||
        startInProgressRef.current ||
        validatingIncomingCallIdsRef.current.has(callId)
      ) {
        return;
      }

      validatingIncomingCallIdsRef.current.add(callId);
      try {
        const canonicalCall =
          verifiedCall ||
          (await callRequest(`/api/chat/calls/${encodeURIComponent(callId)}`))
            .call;
        if (
          canonicalCall.calleeUid !== uid ||
          canonicalCall.participants?.[uid] !== true
        ) {
          await sendCallAction(callId, { action: "cleanup" });
          clearIncomingCallDeepLink(callId);
          return;
        }

        if (
          canonicalCall.status !== CALL_STATUS.RINGING ||
          isCallExpiredFromServer(canonicalCall)
        ) {
          const result = await sendCallAction(callId, { action: "cleanup" });
          if (result.cleaned || result.status !== CALL_STATUS.RINGING) {
            clearIncomingCallDeepLink(callId);
          }
          return;
        }

        if (
          !isActive() ||
          callIdRef.current ||
          startInProgressRef.current ||
          auth.currentUser?.uid !== uid
        ) {
          return;
        }

        callIdRef.current = callId;
        callDirectionRef.current = "incoming";
        locallyAcceptedCallIdRef.current = null;
        setCallError("");
        setCall({
          ...indexEntry,
          ...canonicalCall,
          callId,
          peerUid: canonicalCall.callerUid,
          peerName:
            canonicalCall.callerName ||
            indexEntry?.peerName ||
            "Vitality Member",
          peerAvatar:
            canonicalCall.callerAvatar || indexEntry?.peerAvatar || "",
          direction: "incoming",
          status: CALL_STATUS.RINGING,
          localExpiresAt: computeLocalExpiresAt(canonicalCall),
        });
        clearIncomingCallDeepLink(callId);
      } catch (error) {
        if (error.code === "CALL_NOT_FOUND") {
          try {
            const result = await sendCallAction(callId, {
              action: "cleanup",
            });
            if (
              result.cleaned ||
              ["missing", "unavailable"].includes(result.status)
            ) {
              clearIncomingCallDeepLink(callId);
            }
          } catch (cleanupError) {
            console.error(
              "Could not reconcile an unavailable incoming call:",
              cleanupError,
            );
          }
          return;
        }

        console.error("Could not verify the incoming call:", error);
        setCallError(
          "Could not verify the call with the server. It will remain available to retry.",
        );
      } finally {
        validatingIncomingCallIdsRef.current.delete(callId);
      }
    },
    [sendCallAction, uid],
  );

  useEffect(() => {
    if (subscribedUidRef.current !== uid) {
      subscribedUidRef.current = uid;
      clearCall();
    }

    if (!uid) {
      return undefined;
    }

    let active = true;
    let latestUserCalls = {};
    let rootScanInProgress = false;
    const processIncomingFromIndex = () => {
      if (callIdRef.current || startInProgressRef.current) return;
      const [incoming] = getIncomingCallEntries(latestUserCalls);
      if (incoming) {
        loadIncomingCall(incoming.callId, incoming, () => active);
      }
    };
    const processIncomingDeepLink = () => {
      const callId = new URLSearchParams(window.location.search).get("callId");
      if (callId) loadIncomingCall(callId, null, () => active);
    };
    const onServiceWorkerMessage = (event) => {
      if (
        event.data?.type === "VITALITY_INCOMING_CALL" &&
        typeof event.data.callId === "string"
      ) {
        loadIncomingCall(event.data.callId, null, () => active);
      }
    };
    const recoverIncomingFromRoot = async () => {
      if (
        rootScanInProgress ||
        callIdRef.current ||
        startInProgressRef.current
      ) {
        return;
      }

      rootScanInProgress = true;
      try {
        const { calls } = await callRequest("/api/chat/calls");
        const [incoming] = (calls || [])
          .slice()
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        if (incoming?.callId) {
          loadIncomingCall(incoming.callId, incoming, () => active, incoming);
        }
      } catch (error) {
        console.error("Could not scan canonical incoming calls:", error);
      } finally {
        rootScanInProgress = false;
      }
    };

    processIncomingDeepLink();
    const unsubscribe = onValue(
      ref(rtdb, `userCalls/${uid}`),
      (snapshot) => {
        latestUserCalls = snapshot.val() || {};
        processIncomingFromIndex();
      },
      (error) => {
        console.error("Incoming call subscription failed:", error);
      },
    );
    const retryIncomingCall = () => {
      processIncomingDeepLink();
      processIncomingFromIndex();
      recoverIncomingFromRoot();
    };
    recoverIncomingFromRoot();
    window.addEventListener("online", retryIncomingCall);
    window.addEventListener("popstate", processIncomingDeepLink);
    navigator.serviceWorker?.addEventListener(
      "message",
      onServiceWorkerMessage,
    );
    return () => {
      active = false;
      validatingIncomingCallIdsRef.current.clear();
      unsubscribe();
      window.removeEventListener("online", retryIncomingCall);
      window.removeEventListener("popstate", processIncomingDeepLink);
      navigator.serviceWorker?.removeEventListener(
        "message",
        onServiceWorkerMessage,
      );
    };
  }, [clearCall, loadIncomingCall, uid]);

  useEffect(() => {
    if (!call?.callId || !uid) return undefined;
    const callId = call.callId;
    const remoteSide = call.direction === "outgoing" ? "callee" : "caller";
    const statusUnsubscribe = onValue(
      ref(rtdb, `calls/${callId}/status`),
      (snapshot) => {
        if (!snapshot.exists()) {
          if (callIdRef.current === callId) clearCall();
          return;
        }
        const status = snapshot.val();
        if (TERMINAL_CALL_STATUSES.has(status)) {
          if (callIdRef.current === callId) clearCall();
          return;
        }

        if (endingRef.current) return;

        if (status === "accepted") {
          if (
            call.direction === "incoming" &&
            !acceptingRef.current &&
            locallyAcceptedCallIdRef.current !== callId
          ) {
            if (callIdRef.current === callId) clearCall();
            return;
          }
          setCall((current) =>
            current?.callId === callId && current.status !== "connected"
              ? { ...current, status: "connecting" }
              : current,
          );
        }
      },
      (error) => {
        console.error("Call status subscription failed:", error);
        setCallError("Could not receive call updates.");
      },
    );
    let answerUnsubscribe = () => {};
    if (call.direction === "outgoing") {
      answerUnsubscribe = onValue(
        ref(rtdb, `calls/${callId}/answer`),
        async (snapshot) => {
          const answer = snapshot.val();
          const connection = peerConnectionRef.current;
          if (
            !answer ||
            !connection ||
            remoteDescriptionSetRef.current ||
            remoteDescriptionPendingRef.current
          ) {
            return;
          }
          remoteDescriptionPendingRef.current = true;
          try {
            await connection.setRemoteDescription(
              new RTCSessionDescription(answer),
            );
            remoteDescriptionSetRef.current = true;
            await flushRemoteCandidates();
          } catch (error) {
            console.error("Could not apply the call answer:", error);
            setCallError(error.message || "Could not connect the call.");
          } finally {
            remoteDescriptionPendingRef.current = false;
          }
        },
        (error) => {
          console.error("Call answer subscription failed:", error);
          setCallError("Could not receive the call answer.");
        },
      );
    }
    const candidateUnsubscribe = onValue(
      ref(rtdb, `calls/${callId}/${remoteSide}Candidates`),
      (snapshot) => {
        snapshot.forEach((candidateSnapshot) => {
          const candidateId = candidateSnapshot.key;
          if (!candidateId || remoteCandidateIdsRef.current.has(candidateId)) {
            return;
          }
          remoteCandidateIdsRef.current.add(candidateId);
          const candidate = candidateSnapshot.val();
          const connection = peerConnectionRef.current;
          if (!connection || !remoteDescriptionSetRef.current) {
            remoteCandidateQueueRef.current.push(candidate);
            return;
          }
          if (!candidate?.candidate) return;
          connection
            .addIceCandidate(new RTCIceCandidate(candidate))
            .catch((error) => {
              console.warn("Skipping incompatible remote ICE candidate:", error);
            });
        });
      },
      (error) => {
        console.error("ICE candidate subscription failed:", error);
        setCallError("Could not receive call connection data.");
      },
    );
    const renegotiationUnsubscribe = onValue(
      ref(rtdb, `calls/${callId}/renegotiation`),
      async (snapshot) => {
        const data = snapshot.val();
        const connection = peerConnectionRef.current;
        if (!data || !connection || !data.seq) return;

        // Remote peer initiated an ICE restart offer -> answer it
        if (
          data.fromUid &&
          data.fromUid !== uid &&
          data.offer &&
          !data.answer &&
          handledRenegotiationSeqRef.current !== data.seq
        ) {
          handledRenegotiationSeqRef.current = data.seq;
          try {
            await connection.setRemoteDescription(
              new RTCSessionDescription(data.offer),
            );
            const answer = await connection.createAnswer();
            await connection.setLocalDescription(answer);
            await sendCallAction(callId, {
              action: "reanswer",
              answer: connection.localDescription.toJSON(),
            });
          } catch (error) {
            console.error("Could not handle ICE restart offer:", error);
          }
          return;
        }

        // We initiated an ICE restart offer and peer replied with reanswer -> apply it
        if (
          data.fromUid === uid &&
          data.answer &&
          handledRenegotiationSeqRef.current !== data.seq
        ) {
          handledRenegotiationSeqRef.current = data.seq;
          try {
            if (connection.signalingState === "have-local-offer") {
              await connection.setRemoteDescription(
                new RTCSessionDescription(data.answer),
              );
            }
          } catch (error) {
            console.error("Could not apply ICE restart answer:", error);
          }
        }
      },
    );
    callSubscriptionsRef.current = [
      statusUnsubscribe,
      answerUnsubscribe,
      candidateUnsubscribe,
      renegotiationUnsubscribe,
    ];
    return () => {
      statusUnsubscribe();
      answerUnsubscribe();
      candidateUnsubscribe();
      renegotiationUnsubscribe();
      callSubscriptionsRef.current = [];
    };
  }, [
    call?.callId,
    call?.direction,
    clearCall,
    flushRemoteCandidates,
    sendCallAction,
    uid,
  ]);

  useEffect(() => {
    if (call?.status !== "ringing") return undefined;
    return startCallTone(call.direction === "incoming" ? "incoming" : "outgoing");
  }, [call?.direction, call?.status]);

  useEffect(() => {
    const deadline = call?.localExpiresAt ?? call?.expiresAt;
    if (call?.status !== "ringing" || !deadline) return undefined;
    const timeout = Math.max(0, deadline - Date.now());
    const timeoutId = setTimeout(() => {
      endCall("missed");
    }, timeout);
    return () => clearTimeout(timeoutId);
  }, [call?.expiresAt, call?.localExpiresAt, call?.status, endCall]);

  useEffect(() => {
    if (!call?.callId || !["connecting", "connected"].includes(call.status)) {
      return undefined;
    }

    const intervalId = setInterval(() => {
      sendCallAction(call.callId, { action: "heartbeat" }).catch((error) => {
        console.error("Call heartbeat failed:", error);
        setCallError(error.message || "Call connection may have expired.");
        if (error.code === "CALL_EXPIRED") {
          endCall("ended");
        }
      });
    }, 20_000);
    return () => clearInterval(intervalId);
  }, [call?.callId, call?.status, endCall, sendCallAction]);

  useEffect(() => {
    if (!call?.callId) return undefined;
    const retryCandidateDelivery = () => {
      if (!localCandidatesReadyRef.current) return;
      flushLocalCandidates(call.callId).catch((error) => {
        console.error("Could not retry call candidate delivery:", error);
        setCallError(error.message || "Call connection data is delayed.");
      });
    };
    window.addEventListener("online", retryCandidateDelivery);
    return () => window.removeEventListener("online", retryCandidateDelivery);
  }, [call?.callId, flushLocalCandidates]);

  useEffect(() => {
    if (!call?.callId) return undefined;
    const activeCallId = call.callId;
    const handlePageHide = () => {
      const user = auth.currentUser;
      if (!user || callIdRef.current !== activeCallId) return;
      user
        .getIdToken()
        .then((token) =>
          fetch(`/api/chat/calls/${encodeURIComponent(activeCallId)}`, {
            method: "POST",
            keepalive: true,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ action: "end", reason: "ended" }),
          }),
        )
        .catch(() => {});
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [call?.callId]);

  useEffect(
    () => () => {
      clearCall();
    },
    [clearCall],
  );

  const value = {
    call,
    starting,
    startCall,
  };

  return (
    <CallContext.Provider value={value}>
      <CallNotificationSetup />
      {children}
      {call && (
        <CallOverlay
          key={call.callId}
          call={call}
          localStream={localStream}
          remoteStream={remoteStream}
          callError={callError}
          starting={starting}
          reconnecting={reconnecting}
          canReconnect={canReconnect}
          microphoneEnabled={microphoneEnabled}
          cameraEnabled={cameraEnabled}
          onAccept={acceptCall}
          onEnd={endCall}
          onReconnect={triggerIceRestart}
          onToggleMicrophone={toggleMicrophone}
          onToggleCamera={toggleCamera}
        />
      )}
      {!call && callError && (
        <div
          role="alert"
          className="fixed right-4 top-4 z-[130] flex max-w-sm items-center gap-3 rounded-xl bg-red-700 px-4 py-3 text-sm text-white shadow-xl"
        >
          <span>{callError}</span>
          <button
            type="button"
            onClick={() => setCallError("")}
            aria-label="Dismiss call error"
            className="rounded px-2 py-1 font-semibold hover:bg-white/15"
          >
            Dismiss
          </button>
        </div>
      )}
    </CallContext.Provider>
  );
}

export function useCall() {
  const context = useContext(CallContext);
  if (!context) {
    throw new Error("useCall must be used within a CallProvider.");
  }
  return context;
}
