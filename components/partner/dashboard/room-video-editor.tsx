"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Pause, Play, Trash2, Video as VideoIcon } from "lucide-react";
import {
  putFileWithProgress,
  requestJson,
  sha256Hex,
  uploadErrorMessage,
} from "@/lib/partner/upload-client";

type Video = {
  id: string;
  fileName: string;
  status: string;
  publicationStatus: string;
  error: string | null;
  reason: string | null;
  active: boolean;
  previewUrl: string;
};

export function RoomVideoEditor({
  propertyId,
  roomId,
  roomName,
  embedded = false,
}: {
  propertyId: string;
  roomId?: string;
  roomName: string;
  embedded?: boolean;
}) {
  const path = roomId ? `/api/partner/properties/${encodeURIComponent(propertyId)}/room-types/${encodeURIComponent(roomId)}/video` : `/api/partner/properties/${encodeURIComponent(propertyId)}/video`;
  const videoLabel = roomId ? "Room video" : "Hotel video";
  const [videos, setVideos] = useState<Video[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const response = await fetch(path, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok)
      throw new Error(body.error || "Unable to load room video.");
    const pending = (body.videos as Video[]).find(
      (video) => !video.active && video.status === "pending",
    );
    if (pending && roomId) {
      await requestJson(path, { action: "process", id: pending.id });
      const refreshed = await fetch(path, { cache: "no-store" });
      const result = await refreshed.json();
      if (!refreshed.ok)
        throw new Error(result.error || "Unable to load room video.");
      setVideos(result.videos);
    } else setVideos(body.videos);
  }, [path, roomId]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().catch((error) => setMessage(error.message));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    if (
      !videos.some((video) =>
        ["queued", "processing", "unpublishing"].includes(
          video.publicationStatus,
        ),
      )
    )
      return;
    const timer = window.setInterval(() => {
      void load().catch(() => {});
    }, 10000);
    return () => window.clearInterval(timer);
  }, [load, videos]);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (
      !["video/mp4", "video/quicktime"].includes(file.type) ||
      !file.size ||
      file.size > 100 * 1024 * 1024
    ) {
      setMessage("Choose an MP4 or MOV video up to 100 MB.");
      return;
    }
    setBusy(true);
    setMessage("");
    setProgress(0);
    try {
      const checksum = await sha256Hex(file);
      const signed = await requestJson<{
        uploadId: string;
        uploadUrl: string;
        headers: Record<string, string>;
      }>(path, {
        action: "upload",
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        checksum,
      });
      await putFileWithProgress(
        signed.uploadUrl,
        signed.headers,
        file,
        setProgress,
      );
      await requestJson(path, {
        action: "finalize",
        uploadId: signed.uploadId,
      });
      await load();
      setMessage("Video uploaded and is being processed.");
    } catch (error) {
      setMessage(uploadErrorMessage(error));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };
  const remove = async (video: Video) => {
    if (
      !window.confirm(
        `Delete ${video.active ? "the published" : "this"} ${roomId ? "room" : "hotel"} video?`,
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      await requestJson(path, { id: video.id }, "DELETE");
      await load();
      setMessage("Video removed.");
    } catch (error) {
      setMessage(uploadErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const hasPending = videos.some((video) => !video.active);
  const Wrapper = embedded ? "div" : "section";
  const uploadButton = !hasPending ? (
    <label className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 text-xs font-semibold text-[#061224] shadow-2xs hover:border-[#061224] hover:bg-[#061224] hover:text-white transition-all">
      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      <span>
        {busy
          ? progress === 100
            ? "Saving…"
            : `${progress ?? 0}%`
          : videos.length
            ? "Replace video"
            : "Choose video"}
      </span>
      <input
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        disabled={busy}
        className="sr-only"
        onChange={(event) => {
          void upload(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
    </label>
  ) : null;
  return (
    <Wrapper
      className={embedded ? "space-y-3" : "space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs"}
      aria-label={embedded ? undefined : videoLabel}
    >
      {embedded ? (
        uploadButton ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/80 px-3 py-2.5">
            <p className="text-xs text-slate-500">MP4 or MOV up to 100 MB.</p>
            {uploadButton}
          </div>
        ) : null
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#061224]">
              <VideoIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-[#061224] leading-tight">
                {videoLabel}{" "}
                <span className="font-medium text-slate-400">(optional)</span>
              </h3>
              <p className="text-[11px] font-medium text-slate-500 mt-0.5 truncate">
                MP4 or MOV for {roomName}
              </p>
            </div>
          </div>
          {uploadButton}
        </div>
      )}

      {videos.map((video) => (
        <div
          key={video.id}
          className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3"
        >
          <VideoPreview src={video.previewUrl} fileName={video.fileName} />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#061224]">
                {video.fileName}
              </p>
              <p className="text-[11px] font-medium text-slate-500">
                {video.active
                  ? "Live"
                  : video.status === "rejected"
                    ? "Rejected"
                    : video.publicationStatus === "failed"
                      ? "Processing failed"
                      : ["queued", "processing"].includes(
                            video.publicationStatus,
                          )
                        ? "Processing"
                        : "Processing"}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove(video)}
              aria-label="Delete video"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete video
            </button>
          </div>
          {video.reason && (
            <p className="text-xs text-rose-700">Reason: {video.reason}</p>
          )}
          {video.error && (
            <p className="text-xs text-rose-700">
              Processing failed. Please contact support or remove and upload
              again.
            </p>
          )}
        </div>
      ))}

      {hasPending && (
        <p className="text-[11px] text-slate-500">
          Remove this video to upload another. Any live video remains visible
          until its replacement finishes processing.
        </p>
      )}
      {message && (
        <p role="status" className="text-xs font-medium text-slate-700">
          {message}
        </p>
      )}
    </Wrapper>
  );
}

function VideoPreview({ src, fileName }: { src: string; fileName: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  const toggle = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play();
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  return (
    <div className="group relative overflow-hidden rounded-lg bg-black">
      <video
        ref={videoRef}
        preload="metadata"
        playsInline
        src={src}
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        className="max-h-52 w-full cursor-pointer object-contain"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? `Pause ${fileName}` : `Play ${fileName}`}
        className={`absolute inset-0 m-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#061224]/80 text-white shadow-md backdrop-blur-xs transition-opacity cursor-pointer hover:bg-[#061224] ${
          playing ? "opacity-0 group-hover:opacity-100" : "opacity-100"
        }`}
      >
        {playing ? (
          <Pause className="h-5 w-5" />
        ) : (
          <Play className="h-5 w-5 translate-x-0.5" />
        )}
      </button>
    </div>
  );
}
