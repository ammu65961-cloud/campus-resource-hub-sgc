import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { UserRole } from '../src/types.ts';

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const SESSION_COOKIE_NAME = 'crh_session';

const ALLOWED_EXTENSIONS: Record<string, { mime: string; label: string }> = {
  '.pdf': { mime: 'application/pdf', label: 'PDF Document' },
  '.pptx': {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    label: 'PowerPoint Presentation (.pptx)',
  },
  '.ppt': {
    mime: 'application/vnd.ms-powerpoint',
    label: 'PowerPoint Presentation (.ppt)',
  },
};

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

const revokedTokenIds = new Set<string>();
let externalRevocationChecker: ((jti: string) => boolean) | null = null;

export function registerRevocationChecker(fn: (jti: string) => boolean): void {
  externalRevocationChecker = fn;
}

export interface SessionPayload {
  jti: string;
  uid: number;
  cid: number;
  role: UserRole;
  exp: number;
}

export function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3) {
    return false;
  }
  const [, salt, hexKey] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexKey, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function timingSafeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function issueSessionToken(userId: number, collegeId: number, role: UserRole): string {
  const payload: SessionPayload = {
    jti: crypto.randomUUID(),
    uid: userId,
    cid: collegeId,
    role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  if (!timingSafeStringCompare(sig, expectedSig)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.uid !== 'number' || typeof parsed.cid !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    if (revokedTokenIds.has(parsed.jti) || (externalRevocationChecker && externalRevocationChecker(parsed.jti))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): SessionPayload | null {
  const payload = verifySessionToken(token);
  if (payload) {
    revokedTokenIds.add(payload.jti);
  }
  return payload;
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function extractSessionCookie(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

// Sliding-window rate limiter for login, verification, and password-reset endpoints
interface RateEntry {
  timestamps: number[];
}
const rateBuckets = new Map<string, RateEntry>();

export function checkRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = rateBuckets.get(bucketKey);
  const recent = existing ? existing.timestamps.filter((t) => t > cutoff) : [];
  if (recent.length >= maxAttempts) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(bucketKey, { timestamps: recent });
    return { allowed: false, retryAfterSec };
  }
  rateBuckets.set(bucketKey, { timestamps: recent });
  return { allowed: true, retryAfterSec: 0 };
}

export function recordRateLimitHit(bucketKey: string, windowMs: number): void {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = rateBuckets.get(bucketKey);
  const recent = existing ? existing.timestamps.filter((t) => t > cutoff) : [];
  recent.push(now);
  rateBuckets.set(bucketKey, { timestamps: recent });
}

export function clearRateLimit(bucketKey: string): void {
  rateBuckets.delete(bucketKey);
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.basename(rawName || 'document.pdf')
    .replace(/[\x00-\x1F\x7F<>:"/\\|?*]+/g, '_')
    .trim();
  return base.slice(0, 140) || 'document.pdf';
}

function hasValidMagicBytes(ext: string, buffer: Buffer): boolean {
  if (buffer.length < 5) {
    return false;
  }
  if (ext === '.pdf') {
    // %PDF-
    return (
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46 &&
      buffer[4] === 0x2d
    );
  }
  if (ext === '.pptx') {
    // ZIP container: PK\x03\x04
    return (
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04
    );
  }
  if (ext === '.ppt') {
    // OLE2 Compound Document: D0 CF 11 E0
    return (
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0
    );
  }
  return false;
}

export interface ValidatedUpload {
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  fileSize: number;
  buffer: Buffer;
}

export function validateBase64Upload(rawFilename: string, base64Content: string): ValidatedUpload {
  const originalFilename = sanitizeOriginalFilename(rawFilename);
  const ext = path.extname(originalFilename).toLowerCase();
  const allowed = ALLOWED_EXTENSIONS[ext];
  if (!allowed) {
    throw new Error('Only PDF (.pdf) and PowerPoint (.ppt, .pptx) files are permitted.');
  }

  const cleaned = base64Content.includes(',') ? base64Content.split(',')[1] : base64Content;
  if (!cleaned || cleaned.trim().length === 0) {
    throw new Error('Uploaded file content is empty.');
  }

  const buffer = Buffer.from(cleaned.trim(), 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded file could not be decoded.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds the 15 MB maximum upload size.');
  }
  if (!hasValidMagicBytes(ext, buffer)) {
    throw new Error(
      `File content does not match the ${ext.toUpperCase()} format signature. Please upload a valid file.`
    );
  }

  const storedFilename = `${crypto.randomUUID()}${ext}`;
  return {
    originalFilename,
    storedFilename,
    mimeType: allowed.mime,
    fileSize: buffer.length,
    buffer,
  };
}

export function resolveConfinedUploadPath(storedFilename: string): string {
  if (!storedFilename || storedFilename.includes('/') || storedFilename.includes('\\') || storedFilename.includes('..')) {
    throw new Error('Invalid storage filename.');
  }
  const resolved = path.resolve(UPLOADS_DIR, storedFilename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Path traversal blocked.');
  }
  return resolved;
}

export function writeUploadFile(storedFilename: string, buffer: Buffer): void {
  ensureUploadsDir();
  const targetPath = resolveConfinedUploadPath(storedFilename);
  fs.writeFileSync(targetPath, buffer);
}

export function deleteUploadFileSafe(storedFilename: string): void {
  try {
    const targetPath = resolveConfinedUploadPath(storedFilename);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export const STUDENT_EMAIL_ERROR = 'Students must register using a Gmail address.';
export const FACULTY_EMAIL_ERROR =
  'Faculty members must use their official @sgcpdy.com college email address.';

export function validateRoleEmailDomain(role: UserRole, rawEmail: string): string | null {
  const normalized = rawEmail.trim().toLowerCase();
  if (!isValidEmail(normalized)) {
    return 'Please enter a valid email address.';
  }
  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf('@')) {
    return 'Please enter a valid email address.';
  }
  const domain = normalized.slice(atIndex + 1);
  if (role === 'STUDENT' && domain !== 'gmail.com') {
    return STUDENT_EMAIL_ERROR;
  }
  if (role === 'FACULTY' && domain !== 'sgcpdy.com') {
    return FACULTY_EMAIL_ERROR;
  }
  return null;
}
