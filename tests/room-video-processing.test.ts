import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectRoomVideo, transcodeRoomVideo } from "../workers/media/video";

describe("room video processing", () => {
  let directory: string;
  let input: string;
  let checksum: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "helpkey-video-test-"));
    input = join(directory, "source.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=160x120:d=0.2", "-c:v", "libx264", "-pix_fmt", "yuv420p", input]);
    checksum = createHash("sha256").update(await readFile(input)).digest("hex");
  });
  afterAll(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });
  it("validates the content and generates a playable video and poster", async () => {
    expect(await inspectRoomVideo(input, checksum)).toEqual({ width: 160, height: 120 });
    const output = join(directory, "playback.mp4"), poster = join(directory, "poster.jpg");
    await transcodeRoomVideo(input, output, poster);
    expect((await readFile(output)).length).toBeGreaterThan(0);
    expect((await readFile(poster)).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });
  it("rejects a checksum mismatch and disguised non-video content", async () => {
    await expect(inspectRoomVideo(input, "0".repeat(64))).rejects.toThrow("ROOM_VIDEO_CHECKSUM_MISMATCH");
    const fake = join(directory, "fake.mp4");
    const bytes = Buffer.from("not a video");
    await writeFile(fake, bytes);
    await expect(inspectRoomVideo(fake, createHash("sha256").update(bytes).digest("hex"))).rejects.toThrow();
  });
});
