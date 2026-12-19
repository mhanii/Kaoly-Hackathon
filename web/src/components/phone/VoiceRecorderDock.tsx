"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  Send,
  Square,
  VolumeX,
} from "lucide-react";
import { useLang } from "@/components/ui";

const MAX_AUDIO_BYTES = 2_800_000; // safely below 3 MB API limit
const MAX_DURATION_SEC = 45;
const MIN_DURATION_SEC = 0.55;
const SILENCE_PEAK_THRESHOLD = 0.012;
const BAR_COUNT = 18;

type MicErrorKind = "refused" | "missing" | "silence" | "too_large" | "other";

export type VoiceRecorderDockProps = {
  busy: boolean;
  elapsedWaitingSec: number;
  offline: boolean;
  onSubmitText: (text: string) => Promise<void> | void;
  onSubmitAudio: (audio: {
    base64: string;
    mime: string;
    durationSec: number;
  }) => Promise<void> | void;
};

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(blob);
  });
}

export function VoiceRecorderDock({
  busy,
  elapsedWaitingSec,
  offline,
  onSubmitText,
  onSubmitAudio,
}: VoiceRecorderDockProps) {
  const { t } = useLang();
  const reduced = useReducedMotion();

  const [recording, setRecording] = useState(false);
  const [tapMode, setTapMode] = useState(false);
  const [showText, setShowText] = useState(false);
  const [textDraft, setTextDraft] = useState("");
  const [recordSec, setRecordSec] = useState(0);
  const [levels, setLevels] = useState<number[]>(() =>
    Array.from({ length: BAR_COUNT }, () => 0.12),
  );
  const [micError, setMicError] = useState<{
    kind: MicErrorKind;
    message: string;
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const peakRmsRef = useRef<number>(0);
  const activeFramesRef = useRef<number>(0);
  const startingRef = useRef<boolean>(false);
  const stopRequestedBeforeStartRef = useRef<boolean>(false);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  const cleanupMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (tickRef.current !== null) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => cleanupMedia();
  }, [cleanupMedia]);

  const stopRecording = useCallback(() => {
    if (startingRef.current) {
      stopRequestedBeforeStartRef.current = true;
      return;
    }
    const mr = mediaRecorderRef.current;
    if (mr && mr.state === "recording") {
      try {
        mr.stop();
      } catch {
        cleanupMedia();
        setRecording(false);
      }
    }
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    if (busy || recording || startingRef.current) return;
    setMicError(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicError({
        kind: "missing",
        message: t(
          "Le micro n'est pas disponible sur ce navigateur. Tapez une note courte ou utilisez un exemple.",
          "Microphone is unavailable in this browser. Type a short note or tap a sample note.",
        ),
      });
      setShowText(true);
      return;
    }

    startingRef.current = true;
    stopRequestedBeforeStartRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (stopRequestedBeforeStartRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        startingRef.current = false;
        setMicError({
          kind: "silence",
          message: t(
            "Appui trop court. Maintenez le bouton tout en parlant, puis relâchez.",
            "Pressed too briefly. Hold the button while speaking, then release.",
          ),
        });
        return;
      }

      streamRef.current = stream;
      chunksRef.current = [];
      peakRmsRef.current = 0;
      activeFramesRef.current = 0;
      startedAtRef.current = performance.now();

      const mime = pickMimeType();
      const mr = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = mr;

      // Live audio level meter via AudioContext + AnalyserNode
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);

        const sample = () => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / data.length);
          if (rms > peakRmsRef.current) peakRmsRef.current = rms;
          if (rms > SILENCE_PEAK_THRESHOLD) activeFramesRef.current += 1;

          const norm = Math.min(1, rms * 6.5);
          setLevels((prev) => {
            const next = prev.slice(1);
            next.push(Math.max(0.12, norm));
            return next;
          });
          rafRef.current = requestAnimationFrame(sample);
        };
        rafRef.current = requestAnimationFrame(sample);
      } catch {
        // AudioContext optional; recording still proceeds cleanly
      }

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      mr.onstop = async () => {
        const elapsedSec = (performance.now() - startedAtRef.current) / 1000;
        const finalMime = mr.mimeType || mime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const peak = peakRmsRef.current;
        const hasAudioCtx = audioCtxRef.current !== null;
        cleanupMedia();
        setRecording(false);
        setRecordSec(0);
        setLevels(Array.from({ length: BAR_COUNT }, () => 0.12));

        if (elapsedSec < MIN_DURATION_SEC) {
          setMicError({
            kind: "silence",
            message: t(
              "Appui trop court. Maintenez le bouton au moins une seconde en parlant.",
              "Too short. Hold the button for at least one second while speaking.",
            ),
          });
          return;
        }

        if (hasAudioCtx && peak < SILENCE_PEAK_THRESHOLD) {
          setMicError({
            kind: "silence",
            message: t(
              "Aucun son capté. Parlez un peu plus près du micro, ou appuyez sur une note prête.",
              "No sound detected. Speak closer to the mic, or tap a sample note.",
            ),
          });
          return;
        }

        if (blob.size > MAX_AUDIO_BYTES) {
          setMicError({
            kind: "too_large",
            message: t(
              "Message trop lourd (limite 3 Mo). Faites une note vocale de 10 à 30 secondes.",
              "Recording exceeds 3 MB. Keep voice notes between 10 and 30 seconds.",
            ),
          });
          return;
        }

        try {
          const base64 = await blobToBase64(blob);
          await onSubmitAudio({
            base64,
            mime: finalMime.split(";")[0] || "audio/webm",
            durationSec: Math.round(elapsedSec),
          });
        } catch {
          setMicError({
            kind: "other",
            message: t(
              "Impossible de lire l'enregistrement. Réessayez ou tapez votre note.",
              "Could not read the recording. Try again or type your note.",
            ),
          });
        }
      };

      mr.start(200);
      startingRef.current = false;
      setRecording(true);
      setRecordSec(0);

      tickRef.current = setInterval(() => {
        const secs = Math.floor((performance.now() - startedAtRef.current) / 1000);
        setRecordSec(secs);
        if (secs >= MAX_DURATION_SEC) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      startingRef.current = false;
      cleanupMedia();
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setMicError({
          kind: "refused",
          message: t(
            "Micro refusé sur cet appareil. Autorisez-le dans le navigateur, ou tapez votre note ci-dessous.",
            "Microphone permission denied. Allow it in browser settings, or type your note below.",
          ),
        });
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setMicError({
          kind: "missing",
          message: t(
            "Aucun micro détecté sur cet appareil. Tapez votre note ou choisissez un exemple.",
            "No microphone found on this device. Type a note or tap a sample.",
          ),
        });
      } else {
        setMicError({
          kind: "other",
          message: t(
            "Le micro n'a pas pu démarrer. Vous pouvez écrire la note directement.",
            "Microphone could not start. You can type the note directly.",
          ),
        });
      }
      setShowText(true);
    }
  }, [busy, recording, cleanupMedia, onSubmitAudio, stopRecording, t]);

  const handleSendText = async () => {
    const trimmed = textDraft.trim();
    if (!trimmed || busy) return;
    setMicError(null);
    await onSubmitText(trimmed);
    setTextDraft("");
  };

  const formattedClock = `0:${String(recordSec).padStart(2, "0")}`;

  return (
    <div className="bg-white border-t border-black/[0.08] px-3.5 pt-3 pb-4 space-y-2.5">
      {/* Live status / silence / mic refusal feedback */}
      <AnimatePresence mode="wait">
        {micError && (
          <motion.div
            key={micError.kind + micError.message}
            initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="status"
            className="rounded-xl bg-[#fff3d8] border border-[#874800]/15 px-3 py-2.5 text-[13px] text-[#6d3a00] flex items-start gap-2"
          >
            {micError.kind === "silence" ? (
              <VolumeX className="w-4 h-4 shrink-0 mt-0.5" />
            ) : micError.kind === "refused" ? (
              <MicOff className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug">{micError.message}</span>
          </motion.div>
        )}

        {busy && (
          <motion.div
            key="busy-banner"
            initial={reduced ? { opacity: 1 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="status"
            aria-live="polite"
            className="rounded-xl bg-[#e8f4ef] border border-[var(--accent)]/15 px-3 py-2.5 text-[13px] text-[#00483a] flex items-center gap-2"
          >
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>
              {elapsedWaitingSec >= 3
                ? t(
                    `Réseau lent (${elapsedWaitingSec} s)… lecture en cours, votre note est gardée.`,
                    `Slow network (${elapsedWaitingSec}s)… still reading, your note is safe.`,
                  )
                : t(
                    "Lecture de la note et vérification des règles…",
                    "Reading note and checking rules…",
                  )}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live audio level meter while recording */}
      <AnimatePresence>
        {recording && (
          <motion.div
            key="level-meter"
            initial={reduced ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl bg-[#ffedeb] border border-[#ad3024]/15 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 shrink-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ad3024]" />
                <span className="font-mono text-sm font-semibold text-[#ad3024] tabular-nums">
                  {formattedClock}
                </span>
              </div>
              <div
                aria-label={t("Niveau sonore du micro", "Microphone audio level")}
                className="flex-1 flex items-center justify-center gap-[3px] h-7"
              >
                {levels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className="w-[4px] rounded-full bg-[#ad3024] transition-[height] duration-75"
                    style={{ height: `${Math.round(Math.max(16, lvl * 100))}%` }}
                  />
                ))}
              </div>
              <span className="text-xs font-medium text-[#ad3024] shrink-0">
                {tapMode
                  ? t("Appuyer pour finir", "Tap to finish")
                  : t("Relâcher", "Release")}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Collapsible text note input */}
      <AnimatePresence>
        {showText && (
          <motion.div
            key="text-composer"
            initial={reduced ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl bg-[#FAFAFA] border border-black/10 p-2.5 space-y-2">
              <textarea
                ref={textInputRef}
                rows={3}
                maxLength={2000}
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void handleSendText();
                  }
                }}
                placeholder={t(
                  "Ex. : Thermostat remplacé en 45 min, tout tourne. Prévoir un devis pour changer la vieille armoire.",
                  "Ex: Replaced thermostat in 45 min, working now. Draft a quote for the old cabinet.",
                )}
                className="w-full bg-white rounded-xl border border-black/[0.08] p-2.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--muted)] resize-none"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--muted)] font-mono">
                  {textDraft.length}/2000
                </span>
                <button
                  type="button"
                  disabled={busy || textDraft.trim().length === 0}
                  onClick={() => void handleSendText()}
                  className="min-h-[44px] px-4 rounded-full bg-[var(--accent)] hover:bg-[#00483a] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <Send className="w-4 h-4" />
                  {offline
                    ? t("Garder hors réseau", "Save offline")
                    : t("Envoyer la note", "Send note")}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main huge one-hand Hold-to-Talk button */}
      <div className="flex items-stretch gap-2">
        <button
          type="button"
          disabled={busy}
          aria-pressed={recording}
          aria-label={
            recording
              ? t("Arrêter l'enregistrement et envoyer", "Stop recording and send")
              : tapMode
                ? t("Appuyer pour parler", "Tap to talk")
                : t("Maintenir pour parler", "Hold to talk")
          }
          onPointerDown={(e) => {
            if (busy) return;
            if (tapMode) return;
            e.preventDefault();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore pointer capture issues on synthetic events
            }
            void startRecording();
          }}
          onPointerUp={(e) => {
            if (tapMode) return;
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }
            stopRecording();
          }}
          onPointerCancel={() => {
            if (!tapMode) stopRecording();
          }}
          onClick={() => {
            if (busy) return;
            if (tapMode) {
              if (recording) stopRecording();
              else void startRecording();
            }
          }}
          onKeyDown={(e) => {
            if (busy) return;
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              if (recording) stopRecording();
              else void startRecording();
            }
          }}
          className={`flex-1 min-h-[78px] rounded-[24px] px-5 select-none touch-none font-semibold text-[16px] tracking-[-0.01em] inline-flex items-center justify-center gap-3 transition-colors ${
            recording
              ? "bg-[#ad3024] text-white shadow-inner"
              : "bg-[var(--accent)] hover:bg-[#00483a] active:bg-[#003b30] text-white shadow-sm"
          }`}
        >
          <span
            className={`w-11 h-11 rounded-full inline-flex items-center justify-center shrink-0 ${
              recording ? "bg-white/20" : "bg-white/15"
            }`}
          >
            {recording ? (
              <Square className="w-5 h-5 fill-current" />
            ) : (
              <Mic className="w-6 h-6" />
            )}
          </span>
          <span className="text-left leading-tight">
            <span className="block">
              {recording
                ? tapMode
                  ? t("Appuyer pour envoyer", "Tap to send")
                  : t("Parlez… relâchez pour envoyer", "Speak… release to send")
                : tapMode
                  ? t("Appuyer pour parler", "Tap to talk")
                  : t("Maintenir pour parler", "Hold to talk")}
            </span>
            <span className="block text-xs font-normal text-white/80 mt-0.5">
              {offline
                ? t(
                    "Hors réseau · la note sera gardée",
                    "Offline · note will be queued",
                  )
                : t(
                    "10 secondes en français suffisent",
                    "10 seconds in French is enough",
                  )}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setShowText((v) => {
              const next = !v;
              if (next) setTimeout(() => textInputRef.current?.focus(), 60);
              return next;
            });
          }}
          aria-expanded={showText}
          aria-label={t("Écrire une note au clavier", "Type a note instead")}
          className={`w-[58px] min-h-[78px] rounded-[20px] border inline-flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors shrink-0 ${
            showText
              ? "bg-[#e8f4ef] border-[var(--accent)]/40 text-[var(--accent)]"
              : "bg-[#FAFAFA] border-black/10 text-[var(--secondary)] hover:bg-neutral-100"
          }`}
        >
          <Keyboard className="w-5 h-5" />
          <span>{t("Écrire", "Type")}</span>
        </button>
      </div>

      {/* Subtle cold-hands / accessibility mode switch */}
      <div className="flex items-center justify-between text-xs text-[var(--muted)] px-1">
        <button
          type="button"
          onClick={() => setTapMode((v) => !v)}
          className="min-h-[36px] inline-flex items-center gap-1.5 text-[var(--secondary)] hover:text-[var(--ink)] underline-offset-2 hover:underline"
        >
          {tapMode
            ? t("Revenir au mode maintenir", "Switch back to hold-to-talk")
            : t(
                "Mains mouillées ? Passer en mode 1 clic",
                "Wet hands? Switch to tap-to-record",
              )}
        </button>
        <span className="font-mono text-[11px]">webm / mp4 · ≤ 3 Mo</span>
      </div>
    </div>
  );
}
