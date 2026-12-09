import { deflateRawSync } from 'node:zlib';

/**
 * A small .zip writer, enough for a folder of text files: deflated where that helps, stored where it doesn't,
 * UTF-8 names, and a folder entry for each folder so every unzipper (Finder, Files on iPhone, Windows) shows
 * them. No Zip64, so it's for copies well under 4 GB and 65,535 files, which a vault of markdown always is.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time, the only kind a zip entry carries: wall-clock time, two-second steps. */
function dosStamp(parts: { year: number; month: number; day: number; hour: number; minute: number; second: number }) {
  const year = Math.min(Math.max(parts.year, 1980), 2107);
  return {
    time: (parts.hour << 11) | (parts.minute << 5) | Math.floor(parts.second / 2),
    date: ((year - 1980) << 9) | (parts.month << 5) | parts.day,
  };
}

function wallClock(at: Date, timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  );
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, second: p.second };
}

/** UTF-8 names (general purpose flag bit 11). */
const UTF8 = 0x0800;
/** Made by Unix, spec version 2.0, so the permission bits in the external attributes are read. */
const MADE_BY = (3 << 8) | 20;
const FILE_MODE = 0o100644 << 16;
const DIR_MODE = (0o40755 << 16) | 0x10;

/** Zip text files: paths use forward slashes, like "Tasks/Work.md". Folders are added for you. */
export function zipFiles(files: Iterable<[string, string]>, opts: { at?: Date; timeZone?: string } = {}): Uint8Array<ArrayBuffer> {
  const { time, date } = dosStamp(wallClock(opts.at ?? new Date(), opts.timeZone ?? 'UTC'));
  const entries: { name: Buffer; data: Buffer; method: number; crc: number; size: number; dir: boolean }[] = [];
  const dirs = new Set<string>();
  for (const [path, content] of files) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = `${parts.slice(0, i).join('/')}/`;
      if (dirs.has(dir)) continue;
      dirs.add(dir);
      entries.push({ name: Buffer.from(dir, 'utf8'), data: Buffer.alloc(0), method: 0, crc: 0, size: 0, dir: true });
    }
    const raw = Buffer.from(content, 'utf8');
    const packed = raw.length > 64 ? deflateRawSync(raw, { level: 9 }) : null;
    const deflate = !!packed && packed.length < raw.length;
    entries.push({ name: Buffer.from(path, 'utf8'), data: deflate ? packed : raw, method: deflate ? 8 : 0, crc: crc32(raw), size: raw.length, dir: false });
  }
  if (entries.length > 0xffff) throw new Error('Too many files for one zip');

  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8, 6);
    local.writeUInt16LE(e.method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(e.crc, 14);
    local.writeUInt32LE(e.data.length, 18);
    local.writeUInt32LE(e.size, 22);
    local.writeUInt16LE(e.name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, e.name, e.data);

    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(MADE_BY, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(UTF8, 8);
    head.writeUInt16LE(e.method, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(e.crc, 16);
    head.writeUInt32LE(e.data.length, 20);
    head.writeUInt32LE(e.size, 24);
    head.writeUInt16LE(e.name.length, 28);
    // Extra field length, comment length, disk number, internal attributes: all zero.
    head.writeUInt32LE((e.dir ? DIR_MODE : FILE_MODE) >>> 0, 38);
    head.writeUInt32LE(offset, 42);
    central.push(head, e.name);

    offset += local.length + e.name.length + e.data.length;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);

  const out = new Uint8Array(offset + cdSize + end.length);
  let at = 0;
  for (const b of [...chunks, ...central, end]) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}
