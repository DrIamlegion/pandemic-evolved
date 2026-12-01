// The second half of `npm run build:itch`: `dist/`, packed into one archive with `index.html`
// at the root and relative asset paths, which is the shape itch.io's HTML5 uploader wants. The
// zip is written by hand on `node:zlib` because a Windows machine has neither `zip` nor 7-Zip on
// it, and a packaging step should not depend on a tool only the CI box happens to have. Entries
// are sorted and stamped with a fixed DOS date, so the same `dist/` always packs to the same
// bytes and a diff can tell a real change from noise.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const OUT = join(ROOT, "release", "pandemic-evolved-itch.zip");

/** itch.io rejects an archive whose `index.html` sits inside a folder, so every entry is named
 *  from `dist/` itself and never from the project root. */
const ENTRY_ROOT = "index.html";

const STORE = 0;
const DEFLATE = 8;
/** Media is already compressed: deflating 5 MB of mp4 only burns time, while the markup and the
 *  bundle compress several times over. Everything outside this list is stored. */
const DEFLATE_EXTENSIONS = new Set([".css", ".html", ".js", ".json", ".map", ".mjs", ".svg", ".txt", ".webmanifest"]);
/** 1980-01-01 00:00 in MS-DOS date/time. Fixed on purpose; see the note at the top. */
const DOS_TIME = 0;
const DOS_DATE = (46 << 9) | (1 << 5) | 1;

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function collectFiles(dir) {
  const files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(full)));
    } else if (entry.isFile()) {
      files.push(full);
    } else {
      throw new Error(`dist/ contains a link or special file, which a static upload cannot carry: ${full}`);
    }
  }
  return files;
}

/** Local file header plus the entry's bytes, returning the central-directory record that points
 *  back at it. Sizes are 32-bit here; the game's 40-odd megabytes are far below the 4 GB zip64
 *  boundary, and a larger `dist/` is a mistake worth failing on rather than silently truncating. */
function writeEntry(record) {
  const name = Buffer.from(record.name, "utf8");
  const body = record.body;
  const deflated = DEFLATE_EXTENSIONS.has(record.extension) ? deflateRawSync(body) : null;
  const method = deflated && deflated.length < body.length ? DEFLATE : STORE;
  const payload = method === DEFLATE ? deflated : body;
  for (const size of [body.length, payload.length, record.offset]) {
    if (size > 0xffffffff) throw new Error(`too large for a non-zip64 archive: ${record.name}`);
  }

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  // Bit 11: names are UTF-8, so a stray non-ASCII name survives unzip and itch's extractor.
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(record.crc, 14);
  local.writeUInt32LE(payload.length, 18);
  local.writeUInt32LE(body.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);

  return {
    chunks: [local, name, payload],
    central: {
      crc: record.crc,
      method,
      compressedSize: payload.length,
      uncompressedSize: body.length,
      offset: record.offset,
      name,
    },
  };
}

function centralRecord(entry) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(entry.method, 10);
  header.writeUInt16LE(DOS_TIME, 12);
  header.writeUInt16LE(DOS_DATE, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.compressedSize, 20);
  header.writeUInt32LE(entry.uncompressedSize, 24);
  header.writeUInt16LE(entry.name.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(entry.offset, 42);
  return Buffer.concat([header, entry.name]);
}

function endOfCentralDirectory(count, size, offset) {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt16LE(0, 4);
  record.writeUInt16LE(0, 6);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size, 12);
  record.writeUInt32LE(offset, 16);
  record.writeUInt16LE(0, 20);
  return record;
}

/** Read the archive back instead of trusting the writer: a wrong offset or a stored method
 *  labelled deflated produces a file that looks fine in a listing and fails on the player's
 *  browser. Returns every entry by name with its inflated bytes. */
function readArchive(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("packed archive has no end-of-central-directory record");
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const entries = new Map();
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error("packed archive has a bad central directory");
    const method = buffer.readUInt16LE(at + 10);
    const compressedSize = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const offset = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    if (buffer.readUInt32LE(offset) !== 0x04034b50) throw new Error(`packed archive has a bad local header: ${name}`);
    const dataAt = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    const payload = buffer.subarray(dataAt, dataAt + compressedSize);
    const body = method === DEFLATE ? inflateRawSync(payload) : payload;
    entries.set(name, body);
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** The two ways an itchy archive fails on upload: no `index.html` at the root, and a path that
 *  starts with `/` (which resolves against the itch CDN instead of the game). Checking the HTML
 *  against the entry list catches a stale `--base` at pack time, not after a 40 MB upload. */
function verify(entries) {
  const html = entries.get(ENTRY_ROOT);
  if (!html) throw new Error(`the archive has no ${ENTRY_ROOT} at its root`);
  const refs = [...html.toString("utf8").matchAll(/(?:src|href)="([^"]*)"/g)].map((match) => match[1]);
  const absolute = refs.filter((ref) => ref.startsWith("/"));
  if (absolute.length > 0) throw new Error(`index.html points at the site root, not at the game: ${absolute.join(", ")}`);
  const missing = refs
    .filter((ref) => ref.startsWith("./"))
    .map((ref) => ref.slice(2).split(/[?#]/)[0])
    .filter((ref) => ref && !entries.has(ref));
  if (missing.length > 0) throw new Error(`index.html references files the archive does not carry: ${missing.join(", ")}`);
  return refs.filter((ref) => ref.startsWith("./")).slice(0, 4);
}

const sourceFiles = await collectFiles(DIST);
if (sourceFiles.length === 0) throw new Error(`dist/ is empty; run \`vite build\` first (or use npm run build:itch)`);

const chunks = [];
const directory = [];
let offset = 0;
let rawBytes = 0;
for (const file of sourceFiles) {
  const name = relative(DIST, file).split(sep).join("/");
  const body = await readFile(file);
  const built = writeEntry({
    name,
    extension: name.slice(name.lastIndexOf(".")),
    body,
    crc: crc32(body),
    offset,
  });
  for (const chunk of built.chunks) {
    chunks.push(chunk);
    offset += chunk.length;
  }
  directory.push(built.central);
  rawBytes += body.length;
}
if (directory.length > 0xffff) throw new Error("too many files for a non-zip64 archive");

const centralOffset = offset;
let centralBytes = 0;
for (const entry of directory) {
  const record = centralRecord(entry);
  chunks.push(record);
  centralBytes += record.length;
}
chunks.push(endOfCentralDirectory(directory.length, centralBytes, centralOffset));

const archive = Buffer.concat(chunks);
await mkdir(join(ROOT, "release"), { recursive: true });
await writeFile(OUT, archive);
const refs = verify(readArchive(archive));

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
console.log(`itch: ${directory.length} files, ${mb(rawBytes)} → ${mb(archive.length)}`);
console.log(`itch: ${relative(ROOT, OUT).split(sep).join("/")}`);
console.log(`itch: ${ENTRY_ROOT} at the root; ${refs.join(" ")}`);
