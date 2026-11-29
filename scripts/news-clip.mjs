// Normalise a downloaded clip into what public/news/ expects.
//
//   npm run news:clip -- ~/Downloads/clip.mp4 --name who-briefing
//   npm run news:clip -- clip.mov --name vaccine-queue --at 2.5 --force
//
// The footage rules live in AGENTS.md: 1280x720, ~700 KB, no audio track, `moov`
// ahead of `mdat` (faststart), and a .webp still of the same name beside it. The
// poster name is load-bearing: `src/news/footage.ts` builds both URLs from one
// clip name, so the pair has to share a basename.
//
// Sources are centre-cropped to 16:9 rather than letterboxed: the desk already
// draws the strip with `object-fit: cover`, so bars would be cropped twice.
//
// Both files are encoded and checked in a temp directory and only moved into
// place once every check passes. A failed run therefore leaves nothing in
// public/news — no half-written clip, and no pair that the overwrite guard would
// then refuse to replace on the retry.
//
// Flags: --name (default: input basename), --at (poster second, default 1.0),
//        --kb (target size, default 700), --out (default public/news),
//        --quality (webp 0-100, default 78), --force (overwrite an existing clip),
//        --topic (detection|cure|deaths|collapse|fallback) appends the name to that
//        pool in src/news/footage.ts, which is the one step the encoder cannot
//        infer. The pool is edited only after the pair has landed, so a failed
//        run can never leave the desk pointing at a clip that does not exist.
import { spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { POOLS, planPool, savePoolEdit } from "./pool.mjs";

const DEFAULTS = { at: "1.0", kb: "700", out: "public/news", quality: "78" };
/** Flags that take a value; `--force` is the only bare one. */
const VALUE_FLAGS = new Set([...Object.keys(DEFAULTS), "name", "topic"]);
const SCALE = "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1";

const FOOTAGE = fileURLToPath(new URL("../src/news/footage.ts", import.meta.url));

function usage(msg) {
  if (msg) console.error(`news:clip: ${msg}\n`);
  console.error(
    "usage: npm run news:clip -- <file> [--name slug] [--at seconds] [--kb 700]\n" +
      "                           [--out dir] [--quality 78] [--force]\n" +
      "                           [--topic detection|cure|deaths|collapse|fallback]",
  );
  process.exit(2);
}

function parseArgs(argv) {
  const args = { ...DEFAULTS, force: false, input: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      if (args.input) usage(`unexpected argument ${a}`);
      args.input = a;
      continue;
    }
    const key = a.slice(2);
    if (key === "force") {
      args.force = true;
      continue;
    }
    if (!VALUE_FLAGS.has(key)) usage(`unknown flag ${a}`);
    const value = argv[++i];
    if (value === undefined) usage(`${a} needs a value`);
    args[key] = value;
  }
  if (!args.input) usage("no input file");
  return args;
}

/**
 * Find ffmpeg/ffprobe: explicit env var, then PATH, then the winget package
 * directory. The winget shim is not on PATH in every shell (the desktop app
 * captures PATH at launch), and ffmpeg is installed but unreachable from those.
 */
function tool(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const candidates = [process.env[name.toUpperCase()], exe].filter(Boolean);

  const packages = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages");
  if (packages && existsSync(packages)) {
    for (const dir of readdirSync(packages)) {
      if (!dir.toLowerCase().startsWith("gyan.ffmpeg")) continue;
      for (const build of readdirSync(join(packages, dir))) {
        candidates.push(join(packages, dir, build, "bin", exe));
      }
    }
  }

  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ["-version"], { encoding: "utf8" });
    if (!probe.error && probe.status === 0) return candidate;
  }
  console.error(
    `news:clip: ${name} not found. Install it (\`winget install Gyan.FFmpeg\`) or set ${name.toUpperCase()} to the executable.`,
  );
  process.exit(2);
}

const FFMPEG = tool("ffmpeg");
const FFPROBE = tool("ffprobe");

/** Last few stderr lines: ffmpeg's own complaint is what explains a failure. */
function tail(stderr, lines = 3) {
  return (stderr ?? "").trim().split("\n").slice(-lines).join("\n");
}

/**
 * Encode steps stay quiet: a pass takes a couple of seconds and the summary
 * carries the outcome, so a progress bar would only be something to scroll past.
 * The full stderr is still kept for the failure path.
 */
function ffmpeg(args, what) {
  const res = spawnSync(FFMPEG, ["-y", "-v", "error", ...args], { encoding: "utf8" });
  if (res.error) throw new Error(`${what} failed to start: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`${what} exited ${res.status}\n${tail(res.stderr)}`);
}

function probe(file) {
  const res = spawnSync(
    FFPROBE,
    ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file],
    { encoding: "utf8" },
  );
  if (res.status !== 0) throw new Error(`ffprobe could not read ${basename(file)}: ${tail(res.stderr, 1)}`);
  const data = JSON.parse(res.stdout);
  const video = (data.streams ?? []).find((s) => s.codec_type === "video");
  if (!video) throw new Error(`${basename(file)} has no video stream`);
  return {
    duration: Number(data.format?.duration ?? 0),
    width: video.width,
    height: video.height,
    audio: (data.streams ?? []).filter((s) => s.codec_type === "audio").length,
  };
}

/** Top-level MP4 box order, which is the only way to prove faststart. */
function boxOrder(file) {
  const data = readFileSync(file);
  const order = [];
  let pos = 0;
  while (pos + 8 <= data.length) {
    let size = data.readUInt32BE(pos);
    order.push(data.toString("latin1", pos + 4, pos + 8));
    if (size === 1) size = Number(data.readBigUInt64BE(pos + 8));
    if (size === 0) break;
    pos += size;
  }
  return order;
}

/**
 * Everything the clip has to satisfy before it may exist in public/news.
 *
 * `source` is the probed input. A download cut short still advertises its full
 * length in the moov box, so a clip that decodes to less than it promised is a
 * truncated file rather than a short one — ffmpeg exits 0 on those, encoding
 * whatever frames it could reach, so nothing else would catch it.
 */
function verify(file, still, source) {
  const problems = [];
  const clip = probe(file);
  if (clip.width !== 1280 || clip.height !== 720) problems.push(`${clip.width}x${clip.height}, not 1280x720`);
  if (clip.audio !== 0) problems.push(`${clip.audio} audio stream(s)`);

  const boxes = boxOrder(file);
  const moov = boxes.indexOf("moov");
  const mdat = boxes.indexOf("mdat");
  if (moov < 0 || mdat < 0 || moov > mdat) problems.push(`box order ${boxes.join(" ")} — moov must precede mdat`);

  const lost = source.duration - clip.duration;
  if (lost > Math.max(0.25, source.duration * 0.05)) {
    problems.push(`decoded ${clip.duration.toFixed(2)}s of ${source.duration.toFixed(2)}s — source looks truncated`);
  }

  const decode = spawnSync(FFMPEG, ["-v", "error", "-i", file, "-f", "null", "-"], { encoding: "utf8" });
  if (decode.status !== 0 || (decode.stderr ?? "").trim()) {
    problems.push(`decode: ${(decode.stderr ?? "").trim().split("\n")[0] || `exit ${decode.status}`}`);
  }

  const stillMeta = probe(still);
  if (stillMeta.width !== 1280 || stillMeta.height !== 720) {
    problems.push(`poster ${stillMeta.width}x${stillMeta.height}, not 1280x720`);
  }
  return { problems, clip, boxes, stillMeta };
}

/** Move into place; a rename across volumes (temp on another drive) still works. */
function publish(from, to) {
  try {
    renameSync(from, to);
  } catch (err) {
    if (err.code !== "EXDEV") throw err;
    copyFileSync(from, to);
  }
}

const args = parseArgs(process.argv.slice(2));
const input = resolve(args.input);
if (!existsSync(input)) usage(`no such file: ${args.input}`);

const name = String(args.name ?? basename(input, extname(input)));
if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
  usage(`--name must be lowercase letters, digits and dashes (got ${JSON.stringify(name)})`);
}

// Numbers are validated before ffmpeg is invoked: `--kb hello` would otherwise
// reach the encoder as `NaNk` and fail with a message about the wrong thing.
const targetKb = Number(args.kb);
if (!Number.isFinite(targetKb) || targetKb <= 0) {
  usage(`--kb must be a positive number of KB (got ${JSON.stringify(args.kb)})`);
}
const posterAt = Number(args.at);
if (!Number.isFinite(posterAt) || posterAt < 0) {
  usage(`--at must be a non-negative number of seconds (got ${JSON.stringify(args.at)})`);
}
const quality = Number(args.quality);
if (!Number.isInteger(quality) || quality < 0 || quality > 100) {
  usage(`--quality must be a whole number 0-100 (got ${JSON.stringify(args.quality)})`);
}
const topic = args.topic === undefined ? null : String(args.topic);
if (topic && !(topic in POOLS)) {
  usage(`--topic must be one of ${Object.keys(POOLS).join(", ")} (got ${JSON.stringify(topic)})`);
}

const outDir = resolve(args.out);
const video = join(outDir, `${name}.mp4`);
const poster = join(outDir, `${name}.webp`);
if (!args.force && (existsSync(video) || existsSync(poster))) {
  usage(`${basename(video)} already exists; pass --force to replace it`);
}

const work = mkdtempSync(join(tmpdir(), "news-clip-"));
const staged = join(work, `${name}.mp4`);
const stagedPoster = join(work, `${name}.webp`);

try {
  // Planned before encoding, so a conflict or an unexpected pool shape fails
  // while the run can still abort with nothing written. The edit is applied only
  // after the pair lands: footage.ts naming a clip that never arrived would
  // leave the desk cutting to a 404, and Vite reloads the module the moment it
  // changes. The reverse — a landed clip the pool hasn't been told about — is
  // inert, and reported as such.
  if (topic) planPool(readFileSync(FOOTAGE, "utf8"), topic, name);

  const source = probe(input);
  if (!source.duration) throw new Error(`${basename(input)} reports no duration — is it a video?`);

  // ~700 KB over the clip's own length; the 4% covers container and pass overhead.
  const kbps = Math.max(250, Math.round((targetKb * 1024 * 8 * 0.96) / source.duration / 1000));
  const encode = [
    "-an", "-vf", SCALE, "-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p",
    "-b:v", `${kbps}k`, "-maxrate", `${Math.round(kbps * 1.5)}k`, "-bufsize", `${kbps * 3}k`,
  ];

  console.log(`source   ${basename(input)}  ${source.width}x${source.height}  ${source.duration.toFixed(2)}s  ${source.audio} audio`);
  if (source.duration > 8) {
    console.log(`note     ${source.duration.toFixed(1)}s at ~${targetKb} KB is ${kbps} kbps — long clips look soft at 720p`);
  }
  console.log(`target   ${basename(video)}  ${kbps} kbps -> ~${targetKb} KB`);

  const passLog = join(work, "x264");
  ffmpeg(["-i", input, ...encode, "-pass", "1", "-passlogfile", passLog, "-f", "null", "-"], "pass 1");
  ffmpeg(
    ["-i", input, ...encode, "-pass", "2", "-passlogfile", passLog, "-map_metadata", "-1", "-movflags", "+faststart", staged],
    "pass 2",
  );

  // The still has to come from the encoded file, not the source: it is the frame
  // the player shows before the clip starts, so it has to be a frame that exists.
  const at = Math.min(posterAt, Math.max(0, source.duration - 0.1));
  ffmpeg(
    ["-ss", at.toFixed(3), "-i", staged, "-frames:v", "1", "-c:v", "libwebp",
      "-quality", String(quality), "-compression_level", "6", stagedPoster],
    "poster",
  );

  const checked = verify(staged, stagedPoster, source);
  if (checked.problems.length) {
    const err = new Error(`${name} failed ${checked.problems.length} check(s):`);
    err.problems = checked.problems;
    throw err;
  }

  mkdirSync(outDir, { recursive: true });
  try {
    publish(stagedPoster, poster);
    publish(staged, video);
  } catch (err) {
    // A half-published pair is worse than none: the guard would block a retry.
    rmSync(video, { force: true });
    rmSync(poster, { force: true });
    throw err;
  }

  // The pair is already public, so a failure here must not claim otherwise.
  let poolLine = `next     add "${name}" to a topic pool in src/news/footage.ts`;
  if (topic) {
    try {
      const pool = savePoolEdit(FOOTAGE, topic, name);
      poolLine = pool.changed
        ? `pool     ${topic} now lists ${pool.count} clips`
        : `pool     already listed under ${topic} — unchanged`;
    } catch (err) {
      poolLine = `pool     NOT updated — ${err.message}`;
      process.exitCode = 1;
    }
  }

  console.log(
    [
      "",
      `clip     ${video}  ${Math.round(statSync(video).size / 1024)} KB  ${checked.clip.width}x${checked.clip.height}  ${checked.clip.duration.toFixed(2)}s`,
      `poster   ${poster}  ${Math.round(statSync(poster).size / 1024)} KB  ${checked.stillMeta.width}x${checked.stillMeta.height}`,
      `checks   1280x720 · no audio · moov before mdat (${checked.boxes.join(" ")}) · full length · decodes clean`,
      poolLine,
    ].join("\n"),
  );
} catch (err) {
  console.error(`\nnews:clip: ${err.message}`);
  for (const p of err.problems ?? []) console.error(`  - ${p}`);
  console.error(`nothing was written to ${outDir}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
