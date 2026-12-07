"use client";

import { useCallback, useEffect, useState } from "react";
import { putFileWithProgress, requestJson, sha256Hex, uploadErrorMessage } from "@/lib/partner/upload-client";

type Video = { id: string; fileName: string; status: string; publicationStatus: string; error: string | null; reason: string | null; active: boolean; previewUrl: string };

export function RoomVideoEditor({ propertyId, roomId, roomName }: { propertyId: string; roomId: string; roomName: string }) {
  const path = `/api/partner/properties/${encodeURIComponent(propertyId)}/room-types/${encodeURIComponent(roomId)}/video`;
  const [videos, setVideos] = useState<Video[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => { const response = await fetch(path, { cache: "no-store" }); const body = await response.json(); if (!response.ok) throw new Error(body.error || "Unable to load room video."); setVideos(body.videos); }, [path]);
  useEffect(() => { const timer = window.setTimeout(() => { void load().catch(error => setMessage(error.message)); }, 0); return () => window.clearTimeout(timer); }, [load]);
  useEffect(() => { if (!videos.some(video => ["queued", "processing", "unpublishing"].includes(video.publicationStatus))) return; const timer = window.setInterval(() => { void load().catch(() => {}); }, 10000); return () => window.clearInterval(timer); }, [load, videos]);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!["video/mp4", "video/quicktime"].includes(file.type) || !file.size || file.size > 100 * 1024 * 1024) { setMessage("Choose an MP4 or MOV video up to 100 MB."); return; }
    setBusy(true); setMessage(""); setProgress(0);
    try {
      const checksum = await sha256Hex(file);
      const signed = await requestJson<{ uploadId: string; uploadUrl: string; headers: Record<string, string> }>(path, { action: "upload", fileName: file.name, mimeType: file.type, sizeBytes: file.size, checksum });
      await putFileWithProgress(signed.uploadUrl, signed.headers, file, setProgress);
      await requestJson(path, { action: "finalize", uploadId: signed.uploadId });
      await load(); setMessage("Video uploaded and sent for review.");
    } catch (error) { setMessage(uploadErrorMessage(error)); } finally { setBusy(false); setProgress(null); }
  };
  const remove = async (video: Video) => {
    if (!window.confirm(`Delete ${video.active ? "the published" : "this pending"} room video?`)) return;
    setBusy(true); setMessage("");
    try { await requestJson(path, { id: video.id }, "DELETE"); await load(); setMessage("Video removed."); }
    catch (error) { setMessage(uploadErrorMessage(error)); } finally { setBusy(false); }
  };
  const hasPending = videos.some(video => !video.active);
  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4" aria-label="Room video">
    <div><h3 className="text-sm font-bold text-[#061224]">Room video for {roomName}</h3><p className="mt-1 text-xs text-slate-600">Add one MP4 or MOV video up to 100 MB. Guests can watch it after approval.</p></div>
    {videos.map(video => <div key={video.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"><video controls preload="none" src={video.previewUrl} className="max-h-56 w-full rounded-lg bg-black" /><p className="break-all text-xs font-semibold">{video.fileName}</p><p className="text-xs text-slate-600">{video.active ? "Live" : video.status === "rejected" ? "Rejected" : video.publicationStatus === "failed" ? "Processing failed" : ["queued", "processing"].includes(video.publicationStatus) ? "Processing" : "Pending review"}</p>{video.reason && <p className="text-xs text-rose-700">Reason: {video.reason}</p>}{video.error && <p className="text-xs text-rose-700">Processing failed. Please contact support or remove and upload again.</p>}<button type="button" disabled={busy} onClick={() => void remove(video)} className="text-xs font-semibold text-rose-700 underline disabled:opacity-50">Delete video</button></div>)}
    {!hasPending && <label className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-[#092442] bg-white px-4 text-sm font-bold text-[#092442]">{busy ? progress === 100 ? "Saving video…" : `Uploading ${progress ?? 0}%` : videos.length ? "Upload replacement video" : "Choose video"}<input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" disabled={busy} className="sr-only" onChange={event => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /></label>}
    {hasPending && <p className="text-xs text-slate-500">Remove the pending video to upload another. Any live video remains visible until its replacement is approved.</p>}
    {message && <p role="status" className="text-xs text-slate-700">{message}</p>}
  </section>;
}
