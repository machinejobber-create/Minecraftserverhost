'use strict';
// Deciding what a customer is allowed to attach to a support chat, and making it safe to serve back.
//
// The threat model is specific. An attachment is a file one person uploads and another person -
// usually a staff member with far more access - opens. So three things must hold:
//
//   1. What we SAY a file is must come from the bytes, never from the client. A file called
//      screenshot.png whose Content-Type says image/png but which actually starts with "<svg" is an
//      XSS payload if we serve it back as an image. So the type is sniffed and the claim ignored.
//   2. Anything we are not certain about is served as a DOWNLOAD, not inline. Only formats a browser
//      renders harmlessly (real raster images) are shown in the page.
//   3. The name on disk is ours, not theirs. Nothing the customer types reaches the filesystem, so
//      "../../etc/passwd" and "shell.png.php" are not interesting: neither name is ever used.
//
// SVG and HTML are refused outright. Both are active content - an SVG can carry script - and neither
// is something anyone needs to attach to a hosting ticket.

const MAX_BYTES = 10 * 1024 * 1024;   // per file
const MAX_PER_CHAT = 20;
const MAX_NAME = 120;

// What a Minecraft host actually needs attached: screenshots of an error, a crash report, a config,
// a world or plugins archive. `inline` means safe for a browser to render in the page.
const TYPES = [
  { ext: 'png', mime: 'image/png', inline: true, magic: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  { ext: 'jpg', mime: 'image/jpeg', inline: true, magic: [[0xff, 0xd8, 0xff]] },
  { ext: 'gif', mime: 'image/gif', inline: true, magic: [[0x47, 0x49, 0x46, 0x38, 0x37, 0x61], [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]] },
  { ext: 'webp', mime: 'image/webp', inline: true, magic: [[0x52, 0x49, 0x46, 0x46]], at8: [0x57, 0x45, 0x42, 0x50] },
  // Archives and text are never rendered: they download.
  { ext: 'zip', mime: 'application/zip', inline: false, magic: [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06]] },
  { ext: 'log', mime: 'text/plain; charset=utf-8', inline: false, text: true },
  { ext: 'txt', mime: 'text/plain; charset=utf-8', inline: false, text: true },
  { ext: 'yml', mime: 'text/plain; charset=utf-8', inline: false, text: true },
  { ext: 'yaml', mime: 'text/plain; charset=utf-8', inline: false, text: true },
  { ext: 'json', mime: 'text/plain; charset=utf-8', inline: false, text: true },
  { ext: 'properties', mime: 'text/plain; charset=utf-8', inline: false, text: true },
];

// Refused with a reason that names the format, so an honest customer knows what to do instead.
const REFUSED = {
  svg: 'SVG files can contain scripts, so they are not accepted. A PNG or JPG screenshot works.',
  html: 'HTML files are not accepted. Paste the text instead, or attach it as a .txt file.',
  htm: 'HTML files are not accepted. Paste the text instead, or attach it as a .txt file.',
  xhtml: 'HTML files are not accepted. Paste the text instead, or attach it as a .txt file.',
  jar: 'Plugin and mod jars are not accepted here. Upload them to your server from the dashboard.',
  exe: 'Programs are not accepted.',
  dll: 'Programs are not accepted.',
  bat: 'Scripts are not accepted.',
  cmd: 'Scripts are not accepted.',
  sh: 'Scripts are not accepted.',
  ps1: 'Scripts are not accepted.',
  php: 'Scripts are not accepted.',
  js: 'Scripts are not accepted. Paste the code as text instead.',
};

class AttachmentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const startsWith = (buf, bytes, offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

/**
 * What these bytes really are. Returns a TYPES entry, or null when nothing recognises them.
 * The claimed name and Content-Type are not consulted: only the bytes.
 */
function sniff(buf) {
  for (const t of TYPES) {
    if (!t.magic) continue;
    if (!t.magic.some((m) => startsWith(buf, m))) continue;
    if (t.at8 && !startsWith(buf, t.at8, 8)) continue;   // WEBP: "RIFF....WEBP"
    return t;
  }
  return null;
}

/**
 * Does this look like plain text a person wrote - a log, a config, a crash report? Anything with NUL
 * bytes or a lot of control characters is binary pretending to be text, and is refused.
 */
function looksLikeText(buf) {
  const head = buf.subarray(0, Math.min(buf.length, 8192));
  if (head.includes(0)) return false;
  let odd = 0;
  for (const b of head) {
    if (b === 9 || b === 10 || b === 13) continue;        // tab, LF, CR
    if (b < 0x20 || b === 0x7f) odd += 1;
  }
  return odd / Math.max(head.length, 1) < 0.02;
}

/** The start of a text file, used to catch markup hiding behind a .txt or .log name. */
const MARKUP_START = /^\s*(?:<\?xml|<!doctype|<html|<svg|<script|<\?php)/i;

/**
 * Turns whatever the customer typed into a safe display name. This name is only ever shown and sent
 * in a Content-Disposition header - it never touches the filesystem - but it still has to be free of
 * quotes, newlines and directory separators so it cannot break the header or mislead the reader.
 */
function safeName(name, ext) {
  const base = String(name || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .split(/[/\\]/).pop()                 // drop any path the client sent
    .replace(/["'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME);
  const stem = base.replace(/\.[^.]*$/, '').replace(/^\.+/, '') || 'attachment';
  // Always rewritten to the extension the BYTES justify, so screenshot.png.php becomes
  // screenshot.png and a reader is never told something the file is not.
  return `${stem}.${ext}`;
}

/**
 * JPEG and PNG carry metadata that customers do not expect to be sharing - a phone photo can hold
 * GPS coordinates. These strip the metadata segments and keep the image itself, so what staff
 * receive is the picture and nothing else. Unknown or malformed structure is left alone rather than
 * guessed at: the sniffing already proved it is an image.
 */
function stripJpegMetadata(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 3 < buf.length) {
    if (buf[i] !== 0xff) break;                 // not a marker any more: keep the rest as-is
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xda) break;                 // start of scan: image data from here on
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) break;
    // APP1 (Exif/XMP), APP13 (IPTC/Photoshop) and COM (comment) are the metadata carriers.
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe;
    if (!drop) out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  out.push(buf.subarray(i));                    // scan data and everything after
  return Buffer.concat(out);
}

function stripPngMetadata(buf) {
  const SIG = 8;
  if (buf.length < SIG + 12) return buf;
  const out = [buf.subarray(0, SIG)];
  let i = SIG;
  // Text and Exif chunks only. Everything else, including the ones we do not know, is kept: PNG
  // decoders need chunks we have no business second-guessing.
  const DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  while (i + 8 <= buf.length) {
    const len = buf.readUInt32BE(i);
    if (len > buf.length) break;
    const type = buf.toString('latin1', i + 4, i + 8);
    const end = i + 12 + len;                   // length + type + data + CRC
    if (end > buf.length) break;
    if (!DROP.has(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(out);
}

/**
 * A name that cannot break out of a Content-Disposition header. safeName() has already removed
 * quotes and control characters from anything stored, so this is the second line of defence for
 * names that predate these rules, or arrive from anywhere else.
 */
function headerSafe(name) {
  return String(name || 'attachment')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/["\\]/g, '')
    .slice(0, MAX_NAME) || 'attachment';
}

/**
 * The whole decision, in one call. Returns what to store and what to serve it as, or throws an
 * AttachmentError with something a customer can act on.
 */
function accept({ bytes, name }) {
  if (!bytes || !bytes.length) throw new AttachmentError(400, 'That file is empty.');
  if (bytes.length > MAX_BYTES) throw new AttachmentError(413, `Attachments can be up to ${MAX_BYTES / 1024 / 1024} MB.`);

  // The claimed extension decides nothing, but a refused one gets a useful message instead of the
  // generic "not accepted" that sniffing would produce.
  const claimed = String(name || '').split(/[/\\]/).pop().split('.').pop().toLowerCase();
  if (REFUSED[claimed]) throw new AttachmentError(415, REFUSED[claimed]);

  let type = sniff(bytes);
  if (!type) {
    // Nothing matched a binary signature. It may still be a log or a config, which have none.
    if (!looksLikeText(bytes)) {
      throw new AttachmentError(415, 'That file type is not accepted. Screenshots (PNG, JPG), logs and configs (.txt, .log, .yml, .json) and .zip archives are.');
    }
    const head = bytes.toString('utf8', 0, 200);
    if (MARKUP_START.test(head)) {
      throw new AttachmentError(415, 'That file contains markup or script, so it is not accepted. Paste the text into the chat instead.');
    }
    // Keep a recognised text extension if they sent one, so a .yml stays a .yml.
    type = TYPES.find((t) => t.text && t.ext === claimed) || TYPES.find((t) => t.ext === 'txt');
  }

  let data = bytes;
  if (type.ext === 'jpg') data = stripJpegMetadata(bytes);
  else if (type.ext === 'png') data = stripPngMetadata(bytes);

  return {
    data,
    name: safeName(name, type.ext),
    mime: type.mime,
    inline: !!type.inline,
    size: data.length,
    strippedBytes: bytes.length - data.length,
  };
}

module.exports = {
  accept, sniff, safeName, headerSafe, looksLikeText, stripJpegMetadata, stripPngMetadata,
  AttachmentError, MAX_BYTES, MAX_PER_CHAT, TYPES, REFUSED,
};
