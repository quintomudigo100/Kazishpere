import 'dotenv/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import ffmpeg from 'fluent-ffmpeg';
import fs from 'fs';
import fsp from 'fs/promises';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import sharp from 'sharp';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  AI_ASSESSMENT_TRACKS,
  AI_CATEGORY_DESCRIPTION,
  AI_CATEGORY_NAME,
  AI_EXPERIENCE_LEVELS,
  AI_PROJECT_TYPES,
  AI_REVENUE_PRICING,
  AI_SUBCATEGORIES,
  AI_TOOLS_CATALOG,
  AI_VERIFICATION_BADGES,
  AI_WORKER_SKILLS,
  computeAiJobRecommendationScore,
  computeAiWorkerMatchScore,
} from './src/lib/aiCatalog.ts';
import type { AiBadgeLevel, AiWorkerProfile, Job } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase project configuration for server-side ID token verification
interface FirebaseConfigJson {
  projectId?: string;
}
let FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || '';
try {
  const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
  const parsed = JSON.parse(raw) as FirebaseConfigJson;
  if (!FIREBASE_PROJECT_ID && parsed.projectId) {
    FIREBASE_PROJECT_ID = parsed.projectId;
  }
} catch {
  // Handled gracefully if missing
}

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'mudigoomondi@gmail.com').trim().toLowerCase();
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Signing secret for short-lived media playback URLs
const MEDIA_SIGNING_SECRET =
  process.env.MEDIA_SIGNING_SECRET && process.env.MEDIA_SIGNING_SECRET.trim().length >= 16
    ? process.env.MEDIA_SIGNING_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

// Optional AWS S3 / S3-compatible object storage configuration
const S3_BUCKET = (process.env.S3_BUCKET || '').trim();
const S3_REGION = (process.env.S3_REGION || 'us-east-1').trim();
const S3_ENDPOINT = (process.env.S3_ENDPOINT || '').trim();
const S3_ACCESS_KEY_ID = (process.env.S3_ACCESS_KEY_ID || '').trim();
const S3_SECRET_ACCESS_KEY = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
const USE_S3 = Boolean(S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY);

const s3Client = USE_S3
  ? new S3Client({
      region: S3_REGION,
      ...(S3_ENDPOINT ? { endpoint: S3_ENDPOINT, forcePathStyle: true } : {}),
      credentials: {
        accessKeyId: S3_ACCESS_KEY_ID,
        secretAccessKey: S3_SECRET_ACCESS_KEY,
      },
    })
  : null;

// Confined local storage fallback when S3 environment variables are not configured
const UPLOADS_ROOT = path.resolve(__dirname, 'uploads_store');
const TMP_DIR = path.resolve(UPLOADS_ROOT, '_tmp');
const INDEX_FILE = path.resolve(UPLOADS_ROOT, '_index.json');

fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

function safeResolveInDir(baseDir: string, fileName: string): string {
  const clean = path.basename(fileName);
  if (!clean || clean === '.' || clean === '..' || !/^[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new Error('Invalid storage key.');
  }
  const resolved = path.resolve(baseDir, clean);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Storage path escapes upload root.');
  }
  return resolved;
}

// ---- Allowed Formats & Size Limits ----
type FileKind = 'IMAGE' | 'PDF' | 'VIDEO' | 'AUDIO';

const SIZE_LIMITS: Record<FileKind, number> = {
  IMAGE: 10 * 1024 * 1024, // 10 MB
  PDF: 15 * 1024 * 1024, // 15 MB
  AUDIO: 25 * 1024 * 1024, // 25 MB
  VIDEO: 50 * 1024 * 1024, // 50 MB
};

const MAX_UPLOAD_BYTES = Math.max(...Object.values(SIZE_LIMITS));

const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.bash', '.ps1', '.msi', '.dll', '.so', '.dylib',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.php', '.py', '.rb', '.pl',
  '.jar', '.war', '.apk', '.ipa', '.scr', '.vbs', '.vbe', '.hta', '.com', '.pif',
  '.reg', '.svg', '.html', '.htm', '.xhtml', '.xml', '.swf', '.iso', '.dmg',
]);

const ALLOWED_EXTENSIONS: Record<string, { kind: FileKind; mimes: string[]; canonicalExt: string }> = {
  '.pdf': { kind: 'PDF', mimes: ['application/pdf'], canonicalExt: 'pdf' },
  '.jpg': { kind: 'IMAGE', mimes: ['image/jpeg'], canonicalExt: 'jpg' },
  '.jpeg': { kind: 'IMAGE', mimes: ['image/jpeg'], canonicalExt: 'jpg' },
  '.png': { kind: 'IMAGE', mimes: ['image/png'], canonicalExt: 'png' },
  '.webp': { kind: 'IMAGE', mimes: ['image/webp'], canonicalExt: 'webp' },
  '.mp4': { kind: 'VIDEO', mimes: ['video/mp4', 'application/mp4'], canonicalExt: 'mp4' },
  '.mov': { kind: 'VIDEO', mimes: ['video/quicktime', 'video/mp4'], canonicalExt: 'mov' },
  '.webm': { kind: 'VIDEO', mimes: ['video/webm', 'audio/webm'], canonicalExt: 'webm' },
  '.mp3': { kind: 'AUDIO', mimes: ['audio/mpeg', 'audio/mp3'], canonicalExt: 'mp3' },
  '.wav': { kind: 'AUDIO', mimes: ['audio/wav', 'audio/x-wav', 'audio/vnd.wave'], canonicalExt: 'wav' },
  '.m4a': { kind: 'AUDIO', mimes: ['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'video/mp4'], canonicalExt: 'm4a' },
  '.aac': { kind: 'AUDIO', mimes: ['audio/aac', 'audio/x-aac', 'audio/mp4'], canonicalExt: 'aac' },
  '.ogg': { kind: 'AUDIO', mimes: ['audio/ogg', 'application/ogg', 'video/ogg'], canonicalExt: 'ogg' },
};

const MAGIC_ALLOW_BY_KIND: Record<FileKind, Set<string>> = {
  PDF: new Set(['application/pdf']),
  IMAGE: new Set(['image/jpeg', 'image/png', 'image/webp']),
  VIDEO: new Set(['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'application/mp4']),
  AUDIO: new Set([
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
    'audio/vnd.wave',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac',
    'audio/ogg',
    'audio/opus',
    'video/mp4',
    'video/ogg',
    'application/ogg',
    'audio/webm',
  ]),
};

// ---- Metadata Index (for server-side permission checks without Admin SDK IAM) ----
interface StoredMediaRecord {
  id: string;
  user_id: string;
  job_id: string;
  application_id: string;
  deliverable_id: string;
  creator_id: string;
  worker_id: string;
  upload_type: 'requirement' | 'proof';
  access_scope: 'PUBLIC_JOB' | 'PRIVATE_SUBMISSION';
  file_name: string;
  file_format: string;
  mime_type: string;
  kind: FileKind;
  file_size: number;
  stored_key: string;
  thumb_key?: string;
  storage_provider: 's3' | 'local';
  duration_sec?: number;
  bitrate_kbps?: number;
  sample_rate_hz?: number;
  width?: number;
  height?: number;
  scan_status: 'CLEAN';
  created_at: string;
}

let mediaIndex: Record<string, StoredMediaRecord> = {};
try {
  if (fs.existsSync(INDEX_FILE)) {
    mediaIndex = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')) as Record<string, StoredMediaRecord>;
  }
} catch {
  mediaIndex = {};
}

async function saveIndex(): Promise<void> {
  const tmpIdx = `${INDEX_FILE}.tmp`;
  await fsp.writeFile(tmpIdx, JSON.stringify(mediaIndex, null, 2), 'utf8');
  await fsp.rename(tmpIdx, INDEX_FILE);
}

// ---- Firebase ID Token Verification (Public JWKS) ----
interface AuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;

async function getGoogleSecureTokenKeys(): Promise<JwkKey[]> {
  const now = Date.now();
  if (cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification keys.');
  }
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const data = (await resp.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, expiresAt: now + ttlSec * 1000 };
  return keys;
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<AuthUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project ID is not configured on the server.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed auth token.');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported auth token algorithm.');
  }
  const keys = await getGoogleSecureTokenKeys();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Auth signing key not found.');
  }
  const pubKey = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = base64UrlToBuffer(sigB64);
  const valid = crypto.verify('RSA-SHA256', signingInput, pubKey, signature);
  if (!valid) throw new Error('Invalid auth token signature.');

  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Invalid auth token issuer.');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid auth token audience.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Auth token expired. Please sign in again.');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Auth token issued in the future.');
  }
  if (!payload.sub || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) {
    throw new Error('Invalid auth token subject.');
  }
  const email = (payload.email || '').trim().toLowerCase();
  const emailVerified = Boolean(payload.email_verified);
  return {
    uid: payload.sub,
    email,
    emailVerified,
    isAdmin: emailVerified && email === ADMIN_EMAIL,
  };
}

interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const t = header.slice(7).trim();
    return t.length > 10 ? t : null;
  }
  return null;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  try {
    req.authUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid session token.' });
  }
}

// ---- Signed URL Token Helper ----
function createSignedMediaToken(fileId: string, kind: 'file' | 'thumb', ttlSec = 86400): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const msg = `${fileId}:${kind}:${exp}`;
  const sig = crypto.createHmac('sha256', MEDIA_SIGNING_SECRET).update(msg).digest('base64url');
  return `${exp}.${sig}`;
}

function checkSignedMediaToken(fileId: string, kind: 'file' | 'thumb', token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const exp = Number(token.slice(0, dot));
  const sig = token.slice(dot + 1);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  const msg = `${fileId}:${kind}:${exp}`;
  const expected = crypto.createHmac('sha256', MEDIA_SIGNING_SECRET).update(msg).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function canViewRecord(rec: StoredMediaRecord, user: AuthUser): boolean {
  if (user.isAdmin) return true;
  if (rec.user_id === user.uid) return true;
  if (rec.creator_id && rec.creator_id === user.uid) return true;
  if (rec.worker_id && rec.worker_id === user.uid) return true;
  if (rec.upload_type === 'requirement' && rec.access_scope === 'PUBLIC_JOB') return true;
  return false;
}

async function buildUrlsForRecord(rec: StoredMediaRecord): Promise<{ fileUrl: string; thumbnailUrl?: string }> {
  if (USE_S3 && s3Client && rec.storage_provider === 's3') {
    const fileUrl = await getSignedUrl(
      s3Client,
      new GetObjectCommand({ Bucket: S3_BUCKET, Key: rec.stored_key }),
      { expiresIn: 3600 },
    );
    let thumbnailUrl: string | undefined;
    if (rec.thumb_key) {
      thumbnailUrl = await getSignedUrl(
        s3Client,
        new GetObjectCommand({ Bucket: S3_BUCKET, Key: rec.thumb_key }),
        { expiresIn: 3600 },
      );
    }
    return { fileUrl, thumbnailUrl };
  }
  const fTok = createSignedMediaToken(rec.id, 'file', 86400);
  const fileUrl = `/api/uploads/file/${encodeURIComponent(rec.id)}?token=${encodeURIComponent(fTok)}`;
  let thumbnailUrl: string | undefined;
  if (rec.thumb_key) {
    const tTok = createSignedMediaToken(rec.id, 'thumb', 86400);
    thumbnailUrl = `/api/uploads/thumb/${encodeURIComponent(rec.id)}?token=${encodeURIComponent(tTok)}`;
  }
  return { fileUrl, thumbnailUrl };
}

// ---- Malware & Executable Scanner ----
const EICAR_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function scanBufferForThreats(buf: Buffer, kind: FileKind): { clean: boolean; reason?: string } {
  if (buf.length === 0) {
    return { clean: false, reason: 'Empty file rejected.' };
  }
  // Windows PE / COFF executable ("MZ")
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) {
    return { clean: false, reason: 'Executable binary (MZ/PE) detected and blocked.' };
  }
  // Linux ELF binary
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    return { clean: false, reason: 'Executable binary (ELF) detected and blocked.' };
  }
  // Mach-O / Java class
  if (buf.length >= 4) {
    const magic = buf.readUInt32BE(0);
    if (
      magic === 0xfeedface ||
      magic === 0xfeedfacf ||
      magic === 0xcffaedfe ||
      magic === 0xcefaedfe ||
      magic === 0xcafebabe
    ) {
      return { clean: false, reason: 'Executable or compiled bytecode detected and blocked.' };
    }
  }
  // Shell shebang script
  if (buf.length >= 2 && buf[0] === 0x23 && buf[1] === 0x21) {
    return { clean: false, reason: 'Script executable detected and blocked.' };
  }
  // EICAR standard antivirus test signature (scan first 256 KB)
  const sampleAscii = buf.subarray(0, Math.min(buf.length, 256 * 1024)).toString('latin1');
  if (sampleAscii.includes(EICAR_SIGNATURE)) {
    return { clean: false, reason: 'Malware test signature detected and blocked.' };
  }
  // Active PDF script / launch / embedded executable checks
  if (kind === 'PDF') {
    const pdfText = buf.subarray(0, Math.min(buf.length, 2 * 1024 * 1024)).toString('latin1');
    if (!pdfText.startsWith('%PDF-')) {
      return { clean: false, reason: 'File is not a valid PDF document.' };
    }
    if (/\/(JavaScript|JS|Launch|EmbeddedFile)\b/i.test(pdfText)) {
      return { clean: false, reason: 'PDF contains embedded scripts or executables and was blocked.' };
    }
  }
  // Prevent disguised HTML/SVG script payloads in text-sniffable uploads
  if (kind === 'IMAGE' || kind === 'PDF') {
    const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trimStart().toLowerCase();
    if (head.startsWith('<svg') || head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<script')) {
      return { clean: false, reason: 'Active HTML/SVG markup is not allowed in image or PDF uploads.' };
    }
  }
  return { clean: true };
}

function sanitizeDisplayFilename(raw: string): string {
  const base = path.basename(raw || 'file');
  return base.replace(/[\r\n"\\/<>:*?|]/g, '_').slice(0, 180) || 'file';
}

// ---- FFmpeg Probe & Video Poster Thumbnail ----
function probeMedia(filePath: string): Promise<{
  durationSec?: number;
  bitrateKbps?: number;
  sampleRateHz?: number;
  width?: number;
  height?: number;
}> {
  return new Promise((resolve) => {
    ffmpeg.ffprobe(filePath, (err, meta) => {
      if (err || !meta) {
        resolve({});
        return;
      }
      const durationSec =
        meta.format?.duration && Number.isFinite(Number(meta.format.duration))
          ? Number(Number(meta.format.duration).toFixed(2))
          : undefined;
      const bitrateKbps =
        meta.format?.bit_rate && Number.isFinite(Number(meta.format.bit_rate))
          ? Math.round(Number(meta.format.bit_rate) / 1000)
          : undefined;
      const audioStream = meta.streams?.find((s) => s.codec_type === 'audio');
      const videoStream = meta.streams?.find((s) => s.codec_type === 'video');
      const sampleRateHz =
        audioStream?.sample_rate && Number.isFinite(Number(audioStream.sample_rate))
          ? Number(audioStream.sample_rate)
          : undefined;
      const width = videoStream?.width && Number.isFinite(Number(videoStream.width)) ? Number(videoStream.width) : undefined;
      const height =
        videoStream?.height && Number.isFinite(Number(videoStream.height)) ? Number(videoStream.height) : undefined;
      resolve({ durationSec, bitrateKbps, sampleRateHz, width, height });
    });
  });
}

function generateVideoThumbnail(inputPath: string, outputJpgPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const outDir = path.dirname(outputJpgPath);
    const outName = path.basename(outputJpgPath);
    ffmpeg(inputPath)
      .on('end', () => resolve(fs.existsSync(outputJpgPath)))
      .on('error', () => resolve(false))
      .screenshots({
        timestamps: [0.5],
        filename: outName,
        folder: outDir,
        size: '640x?',
      });
  });
}

// ---- Storage Helpers ----
async function putStoredObject(key: string, data: Buffer, contentType: string): Promise<'s3' | 'local'> {
  if (USE_S3 && s3Client) {
    await s3Client.send(
      new PutObjectCommand({
        Bucket: S3_BUCKET,
        Key: key,
        Body: data,
        ContentType: contentType,
      }),
    );
    return 's3';
  }
  const dest = safeResolveInDir(UPLOADS_ROOT, key);
  await fsp.writeFile(dest, data);
  return 'local';
}

async function deleteStoredObject(key: string | undefined, provider: 's3' | 'local'): Promise<void> {
  if (!key) return;
  try {
    if (provider === 's3' && USE_S3 && s3Client) {
      await s3Client.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key }));
    } else {
      const target = safeResolveInDir(UPLOADS_ROOT, key);
      if (fs.existsSync(target)) {
        await fsp.unlink(target);
      }
    }
  } catch {
    // Ignore missing object on cleanup
  }
}

// ---- Multer Config ----
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, TMP_DIR),
    filename: (_req, _file, cb) => cb(null, `tmp_${crypto.randomUUID()}`),
  }),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
    fields: 12,
  },
});

// ---- Express App ----
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/uploads/health', (_req, res) => {
  res.json({
    ok: true,
    storage: USE_S3 ? 's3' : 'local',
    limitsBytes: SIZE_LIMITS,
  });
});

// Upload a single file (multi-file handled cleanly per-file on client for independent progress & retry)
app.post(
  '/api/uploads',
  requireAuth,
  (req: AuthedRequest, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'File exceeds the maximum allowed size (50 MB video / 25 MB audio / 15 MB PDF / 10 MB image).' });
          return;
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid upload request.' });
        return;
      }
      next();
    });
  },
  async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const tempPath = req.file?.path;
    const tempPosterPath = path.resolve(TMP_DIR, `poster_${crypto.randomUUID()}.jpg`);

    try {
      if (!req.file || !tempPath) {
        res.status(400).json({ error: 'No file received.' });
        return;
      }

      const originalName = sanitizeDisplayFilename(req.file.originalname);
      const ext = path.extname(originalName).toLowerCase();

      if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
        res.status(400).json({ error: `File type "${ext || 'unknown'}" is blocked for security reasons.` });
        return;
      }

      const allowedSpec = ALLOWED_EXTENSIONS[ext];
      if (!allowedSpec) {
        res.status(400).json({
          error: `Unsupported format "${ext}". Allowed: PDF, JPG, JPEG, PNG, WEBP, MP4, MOV, WEBM, MP3, WAV, M4A, AAC, OGG.`,
        });
      }
      if (!allowedSpec) return;

      if (req.file.size > SIZE_LIMITS[allowedSpec.kind]) {
        const mb = Math.round(SIZE_LIMITS[allowedSpec.kind] / (1024 * 1024));
        res.status(413).json({
          error: `${allowedSpec.kind} files must be ${mb} MB or smaller.`,
        });
        return;
      }

      const rawUploadType = String(req.body?.uploadType || 'requirement').toLowerCase();
      const uploadType: 'requirement' | 'proof' = rawUploadType === 'proof' ? 'proof' : 'requirement';
      const jobId = typeof req.body?.jobId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(req.body.jobId) ? req.body.jobId : '';
      const creatorId =
        typeof req.body?.creatorId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(req.body.creatorId)
          ? req.body.creatorId
          : uploadType === 'requirement'
            ? user.uid
            : '';
      const workerId =
        typeof req.body?.workerId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(req.body.workerId)
          ? req.body.workerId
          : uploadType === 'proof'
            ? user.uid
            : '';

      let buffer: Buffer = await fsp.readFile(tempPath);

      // Malware & executable signature scan
      const scan = scanBufferForThreats(buffer, allowedSpec.kind);
      if (!scan.clean) {
        res.status(400).json({ error: scan.reason || 'File failed security scan.' });
        return;
      }

      // Magic-byte MIME verification using file-type
      const detected = await fileTypeFromBuffer(buffer);
      if (detected) {
        const allowedMimesForKind = MAGIC_ALLOW_BY_KIND[allowedSpec.kind];
        if (!allowedMimesForKind.has(detected.mime)) {
          res.status(400).json({
            error: `File content (${detected.mime}) does not match the "${ext}" extension.`,
          });
          return;
        }
      } else if (allowedSpec.kind === 'IMAGE' || allowedSpec.kind === 'PDF') {
        res.status(400).json({
          error: `Could not verify valid ${allowedSpec.kind} content in "${originalName}".`,
        });
        return;
      }

      let finalMime = detected?.mime || allowedSpec.mimes[0];
      let finalFormat = allowedSpec.canonicalExt;
      let thumbBuffer: Buffer | undefined;
      let width: number | undefined;
      let height: number | undefined;
      let durationSec: number | undefined;
      let bitrateKbps: number | undefined;
      let sampleRateHz: number | undefined;

      // Process images with Sharp (auto-orient, strip EXIF, optimize, create thumbnail)
      if (allowedSpec.kind === 'IMAGE') {
        try {
          const baseSharp = sharp(buffer, { failOn: 'none' }).rotate();
          const meta = await baseSharp.metadata();
          const resized = baseSharp.resize({
            width: 1920,
            height: 1920,
            fit: 'inside',
            withoutEnlargement: true,
          });
          if (finalFormat === 'png') {
            buffer = await resized.png({ compressionLevel: 8 }).toBuffer();
            finalMime = 'image/png';
          } else if (finalFormat === 'webp') {
            buffer = await resized.webp({ quality: 82 }).toBuffer();
            finalMime = 'image/webp';
          } else {
            buffer = await resized.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
            finalMime = 'image/jpeg';
            finalFormat = 'jpg';
          }
          width = meta.width;
          height = meta.height;
          thumbBuffer = await sharp(buffer)
            .resize({ width: 360, height: 360, fit: 'cover' })
            .webp({ quality: 78 })
            .toBuffer();
        } catch {
          res.status(400).json({ error: 'Corrupted or invalid image file.' });
          return;
        }
      }

      // Probe audio/video metadata and create video poster thumbnail with FFmpeg
      if (allowedSpec.kind === 'AUDIO' || allowedSpec.kind === 'VIDEO') {
        const probe = await probeMedia(tempPath);
        durationSec = probe.durationSec;
        bitrateKbps = probe.bitrateKbps;
        sampleRateHz = probe.sampleRateHz;
        width = probe.width;
        height = probe.height;

        if (allowedSpec.kind === 'VIDEO') {
          const created = await generateVideoThumbnail(tempPath, tempPosterPath);
          if (created) {
            try {
              const posterRaw = await fsp.readFile(tempPosterPath);
              thumbBuffer = await sharp(posterRaw)
                .resize({ width: 480, height: 270, fit: 'cover' })
                .webp({ quality: 78 })
                .toBuffer();
            } catch {
              thumbBuffer = undefined;
            }
          }
        }
      }

      const fileId = `mf_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
      const storedKey = `${fileId}.${finalFormat}`;
      const thumbKey = thumbBuffer ? `thumb_${fileId}.webp` : undefined;

      const storageProvider = await putStoredObject(storedKey, buffer, finalMime);
      if (thumbBuffer && thumbKey) {
        await putStoredObject(thumbKey, thumbBuffer, 'image/webp');
      }

      const record: StoredMediaRecord = {
        id: fileId,
        user_id: user.uid,
        job_id: jobId,
        application_id: '',
        deliverable_id: '',
        creator_id: creatorId,
        worker_id: workerId,
        upload_type: uploadType,
        access_scope: uploadType === 'requirement' ? 'PUBLIC_JOB' : 'PRIVATE_SUBMISSION',
        file_name: originalName,
        file_format: finalFormat,
        mime_type: finalMime,
        kind: allowedSpec.kind,
        file_size: buffer.length,
        stored_key: storedKey,
        ...(thumbKey ? { thumb_key: thumbKey } : {}),
        storage_provider: storageProvider,
        ...(durationSec !== undefined ? { duration_sec: durationSec } : {}),
        ...(bitrateKbps !== undefined ? { bitrate_kbps: bitrateKbps } : {}),
        ...(sample_rate_guard(sampleRateHz) ? { sample_rate_hz: sampleRateHz } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        scan_status: 'CLEAN',
        created_at: new Date().toISOString(),
      };

      mediaIndex[fileId] = record;
      await saveIndex();

      const urls = await buildUrlsForRecord(record);

      res.status(201).json({
        id: record.id,
        user_id: record.user_id,
        job_id: record.job_id,
        creator_id: record.creator_id,
        worker_id: record.worker_id,
        upload_type: record.upload_type,
        access_scope: record.access_scope,
        file_name: record.file_name,
        file_url: urls.fileUrl,
        thumbnail_url: urls.thumbnailUrl || '',
        file_format: record.file_format,
        mime_type: record.mime_type,
        kind: record.kind,
        file_size: record.file_size,
        duration_sec: record.duration_sec,
        bitrate_kbps: record.bitrate_kbps,
        sample_rate_hz: record.sample_rate_hz,
        width: record.width,
        height: record.height,
        scan_status: record.scan_status,
        storage_provider: record.storage_provider,
        created_at: record.created_at,
      });
    } catch (err) {
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Server failed to process uploaded file.' });
    } finally {
      if (tempPath && fs.existsSync(tempPath)) {
        await fsp.unlink(tempPath).catch(() => {});
      }
      if (fs.existsSync(tempPosterPath)) {
        await fsp.unlink(tempPosterPath).catch(() => {});
      }
    }
  },
);

function sample_rate_guard(val?: number): boolean {
  return val !== undefined && Number.isFinite(val);
}

// Bind uploaded files to a job / deliverable / creator / worker after submit
app.post('/api/uploads/bind', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const body = req.body as {
    fileIds?: unknown;
    jobId?: unknown;
    applicationId?: unknown;
    deliverableId?: unknown;
    creatorId?: unknown;
    workerId?: unknown;
    accessScope?: unknown;
  };
  const fileIds = Array.isArray(body.fileIds)
    ? body.fileIds.filter((x): x is string => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x))
    : [];
  const jobId = typeof body.jobId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(body.jobId) ? body.jobId : '';
  const applicationId =
    typeof body.applicationId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(body.applicationId) ? body.applicationId : '';
  const deliverableId =
    typeof body.deliverableId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(body.deliverableId) ? body.deliverableId : '';
  const creatorId =
    typeof body.creatorId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(body.creatorId) ? body.creatorId : '';
  const workerId =
    typeof body.workerId === 'string' && /^[a-zA-Z0-9_-]{0,128}$/.test(body.workerId) ? body.workerId : '';
  const accessScope =
    body.accessScope === 'PUBLIC_JOB' || body.accessScope === 'PRIVATE_SUBMISSION'
      ? body.accessScope
      : undefined;

  let updated = 0;
  for (const id of fileIds) {
    const rec = mediaIndex[id];
    if (!rec) continue;
    if (rec.user_id !== user.uid && !user.isAdmin) continue;
    if (jobId) rec.job_id = jobId;
    if (applicationId) rec.application_id = applicationId;
    if (deliverableId) rec.deliverable_id = deliverableId;
    if (creatorId) rec.creator_id = creatorId;
    if (workerId) rec.worker_id = workerId;
    if (accessScope) rec.access_scope = accessScope;
    updated++;
  }
  if (updated > 0) await saveIndex();
  res.json({ updated });
});

// Mint fresh short-lived signed URLs for authorized users
app.post('/api/uploads/sign', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const body = req.body as { fileIds?: unknown };
  const fileIds = Array.isArray(body.fileIds)
    ? body.fileIds.filter((x): x is string => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x)).slice(0, 30)
    : [];
  const results: Record<string, { fileUrl: string; thumbnailUrl?: string }> = {};
  for (const id of fileIds) {
    const rec = mediaIndex[id];
    if (!rec) continue;
    if (!canViewRecord(rec, user)) continue;
    results[id] = await buildUrlsForRecord(rec);
  }
  res.json({ urls: results });
});

// Stream file or thumbnail securely (supports HMAC ?token= or Authorization Bearer + HTTP Range)
async function serveStoredMedia(req: AuthedRequest, res: Response, kind: 'file' | 'thumb'): Promise<void> {
  const fileId = String(req.params.fileId || '');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(fileId)) {
    res.status(400).json({ error: 'Invalid file ID.' });
    return;
  }
  const rec = mediaIndex[fileId];
  if (!rec) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  const tokenParam = typeof req.query.token === 'string' ? req.query.token : '';
  let authorized = false;
  if (tokenParam && checkSignedMediaToken(fileId, kind, tokenParam)) {
    authorized = true;
  } else {
    const bearer = extractBearerToken(req);
    if (bearer) {
      try {
        const user = await verifyFirebaseIdToken(bearer);
        authorized = canViewRecord(rec, user);
      } catch {
        authorized = false;
      }
    }
  }
  if (!authorized) {
    res.status(403).json({ error: 'You are not authorized to access this file.' });
    return;
  }

  const key = kind === 'thumb' ? rec.thumb_key : rec.stored_key;
  if (!key) {
    res.status(404).json({ error: 'Asset not available.' });
    return;
  }

  if (USE_S3 && s3Client && rec.storage_provider === 's3') {
    const signed = await getSignedUrl(
      s3Client,
      new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }),
      { expiresIn: 900 },
    );
    res.redirect(302, signed);
    return;
  }

  let absPath: string;
  try {
    absPath = safeResolveInDir(UPLOADS_ROOT, key);
  } catch {
    res.status(400).json({ error: 'Invalid file key.' });
    return;
  }
  if (!fs.existsSync(absPath)) {
    res.status(404).json({ error: 'Stored file missing on server.' });
    return;
  }

  const stat = await fsp.stat(absPath);
  const contentType = kind === 'thumb' ? 'image/webp' : rec.mime_type;
  const isDownload = req.query.download === '1';
  const safeName = sanitizeDisplayFilename(rec.file_name);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    isDownload ? `attachment; filename="${safeName}"` : `inline; filename="${safeName}"`,
  );
  res.setHeader('Accept-Ranges', 'bytes');

  const rangeHeader = req.headers.range;
  if (rangeHeader && kind === 'file') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Number(match[2]) : stat.size - 1;
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end < start ||
      start >= stat.size
    ) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const clampedEnd = Math.min(end, stat.size - 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${clampedEnd}/${stat.size}`);
    res.setHeader('Content-Length', String(clampedEnd - start + 1));
    fs.createReadStream(absPath, { start, end: clampedEnd }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(stat.size));
  fs.createReadStream(absPath).pipe(res);
}

app.get('/api/uploads/file/:fileId', (req, res) => {
  void serveStoredMedia(req, res, 'file');
});

app.get('/api/uploads/thumb/:fileId', (req, res) => {
  void serveStoredMedia(req, res, 'thumb');
});

// Delete an uploaded file (owner or admin only)
app.delete('/api/uploads/:fileId', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const fileId = String(req.params.fileId || '');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(fileId)) {
    res.status(400).json({ error: 'Invalid file ID.' });
    return;
  }
  const rec = mediaIndex[fileId];
  if (!rec) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  if (rec.user_id !== user.uid && !user.isAdmin) {
    res.status(403).json({ error: 'Only the file owner or admin can delete this file.' });
    return;
  }
  await deleteStoredObject(rec.stored_key, rec.storage_provider);
  if (rec.thumb_key) {
    await deleteStoredObject(rec.thumb_key, rec.storage_provider);
  }
  delete mediaIndex[fileId];
  await saveIndex();
  res.json({ deleted: true, id: fileId });
});

// ---- AI Smart Job Matching (/api/jobs/smart-match) ----
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface SmartMatchProfileInput {
  skills?: string[];
  bio?: string;
  experience?: string;
  location?: string;
  jobsCompleted?: number;
  rating?: number;
  completedCategories?: string[];
}

interface SmartMatchJobInput {
  id: string;
  title: string;
  category: string;
  subcategory?: string;
  workMode: string;
  locationType?: string;
  location: string;
  requiredSkills?: string[];
  experienceLevel?: string;
  urgency?: string;
  paymentPerWorker: number;
  expectedCompletionTime?: string;
}

app.post('/api/jobs/smart-match', express.json({ limit: '256kb' }), requireAuth, async (req: AuthedRequest, res: Response) => {
  const body = (req.body || {}) as {
    profile?: SmartMatchProfileInput;
    jobs?: SmartMatchJobInput[];
  };
  const jobs = Array.isArray(body.jobs) ? body.jobs.slice(0, 25) : [];
  if (jobs.length === 0) {
    res.json({ source: 'heuristic', matches: [] });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.json({ source: 'heuristic', matches: [] });
    return;
  }

  try {
    const profile = body.profile || {};
    const sanitizedProfile = {
      skills: Array.isArray(profile.skills) ? profile.skills.slice(0, 20) : [],
      bio: String(profile.bio || '').slice(0, 400),
      experience: String(profile.experience || '').slice(0, 400),
      location: String(profile.location || 'Remote (Kenya)').slice(0, 80),
      jobsCompleted: Number(profile.jobsCompleted || 0),
      rating: Number(profile.rating || 5),
      completedCategories: Array.isArray(profile.completedCategories)
        ? profile.completedCategories.slice(0, 15)
        : [],
    };
    const sanitizedJobs = jobs.map((j) => ({
      id: String(j.id).slice(0, 80),
      title: String(j.title || '').slice(0, 120),
      category: String(j.category || '').slice(0, 80),
      subcategory: String(j.subcategory || '').slice(0, 80),
      workMode: String(j.workMode || 'ONLINE').slice(0, 24),
      locationType: String(j.locationType || '').slice(0, 24),
      location: String(j.location || '').slice(0, 80),
      requiredSkills: Array.isArray(j.requiredSkills) ? j.requiredSkills.slice(0, 12) : [],
      experienceLevel: String(j.experienceLevel || 'ANY').slice(0, 24),
      urgency: String(j.urgency || 'STANDARD').slice(0, 24),
      paymentPerWorker: Number(j.paymentPerWorker || 0),
      expectedCompletionTime: String(j.expectedCompletionTime || '').slice(0, 60),
    }));

    const schema = {
      type: 'object',
      properties: {
        matches: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              jobId: { type: 'string' },
              aiBoostScore: { type: 'number' },
              summary: { type: 'string' },
            },
            required: ['jobId', 'aiBoostScore', 'summary'],
          },
        },
      },
      required: ['matches'],
    };

    const prompt = [
      'Score each job from 0 to 100 for this KaziSphere job seeker based on:',
      '1) Required skills and category/subcategory fit',
      '2) Previous completed jobs and category track record',
      '3) Rating & experience level fit',
      '4) Location & remote/physical/hybrid availability',
      'Return a concise 1-sentence reason (max 14 words) per job.',
      `Seeker profile: ${JSON.stringify(sanitizedProfile)}`,
      `Candidate jobs: ${JSON.stringify(sanitizedJobs)}`,
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'You are the KaziSphere job matching engine. Be objective, accurate to skills and location, and strictly return valid JSON matching the schema.',
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });

    const rawText = (interaction as { output_text?: string }).output_text || '';
    const parsed = JSON.parse(rawText) as {
      matches?: { jobId?: string; aiBoostScore?: number; summary?: string }[];
    };
    const matches = Array.isArray(parsed.matches)
      ? parsed.matches
          .filter((m) => typeof m.jobId === 'string')
          .map((m) => ({
            jobId: String(m.jobId),
            aiBoostScore: Math.max(0, Math.min(100, Math.round(Number(m.aiBoostScore || 0)))),
            summary: String(m.summary || '').slice(0, 160),
          }))
      : [];

    res.json({ source: 'gemini', matches });
  } catch (err) {
    console.warn('[smart-match] Gemini fallback to heuristic:', err instanceof Error ? err.message : err);
    res.json({ source: 'heuristic', matches: [] });
  }
});

// ---- AI & Automation Marketplace APIs ----

app.get('/api/ai/categories', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    category: AI_CATEGORY_NAME,
    description: AI_CATEGORY_DESCRIPTION,
    projectTypes: AI_PROJECT_TYPES,
    experienceLevels: AI_EXPERIENCE_LEVELS,
    badges: AI_VERIFICATION_BADGES,
    pricing: AI_REVENUE_PRICING,
    subcategories: AI_SUBCATEGORIES,
  });
});

const AI_PASSING_SCORE_PERCENT = 66;

app.get('/api/ai/skills', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    skills: AI_WORKER_SKILLS,
    tools: AI_TOOLS_CATALOG,
    assessmentTracks: AI_ASSESSMENT_TRACKS.map((track) => ({
      badgeLevel: track.badgeLevel,
      title: track.title,
      passingScore: AI_PASSING_SCORE_PERCENT,
      questions: track.questions.map((q) => ({
        id: q.id,
        question: q.question,
        options: q.options,
      })),
    })),
  });
});

app.post('/api/ai/match-workers', express.json({ limit: '256kb' }), requireAuth, async (req: AuthedRequest, res: Response) => {
  const body = (req.body || {}) as {
    job?: Partial<Job>;
    workers?: AiWorkerProfile[];
  };
  const jobSpec = body.job || {};
  const workers = Array.isArray(body.workers) ? body.workers.slice(0, 30) : [];
  if (workers.length === 0) {
    res.json({ source: 'heuristic', matches: [] });
    return;
  }

  const criteria = {
    requiredSkills: Array.isArray(jobSpec.requiredSkills) ? jobSpec.requiredSkills : [],
    requiredTools: Array.isArray(jobSpec.aiToolsRequired) ? jobSpec.aiToolsRequired : [],
    experienceLevel: jobSpec.aiDifficultyLevel,
    location: jobSpec.location,
    budgetKsh: Number(jobSpec.paymentPerWorker || 0),
  };

  const baseScored = workers.map((worker) => {
    const base = computeAiWorkerMatchScore(worker, criteria);
    return {
      worker_id: worker.worker_id,
      display_name: worker.display_name,
      score: base.score,
      reasons: base.reasons,
    };
  });

  const ai = getGeminiClient();
  if (!ai) {
    baseScored.sort((a, b) => b.score - a.score);
    res.json({ source: 'heuristic', matches: baseScored });
    return;
  }

  try {
    const schema = {
      type: 'object',
      properties: {
        rankings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              workerId: { type: 'string' },
              aiScore: { type: 'number' },
              reason: { type: 'string' },
            },
            required: ['workerId', 'aiScore', 'reason'],
          },
        },
      },
      required: ['rankings'],
    };

    const compactJob = {
      title: String(jobSpec.title || '').slice(0, 120),
      subcategory: String(jobSpec.subcategory || '').slice(0, 80),
      requiredSkills: Array.isArray(jobSpec.requiredSkills) ? jobSpec.requiredSkills.slice(0, 15) : [],
      aiToolsRequired: Array.isArray(jobSpec.aiToolsRequired) ? jobSpec.aiToolsRequired.slice(0, 15) : [],
      aiDifficultyLevel: String(jobSpec.aiDifficultyLevel || 'INTERMEDIATE'),
      location: String(jobSpec.location || 'Remote (Kenya)').slice(0, 80),
      paymentPerWorker: Number(jobSpec.paymentPerWorker || 0),
    };

    const compactWorkers = workers.slice(0, 20).map((w) => ({
      worker_id: w.worker_id,
      display_name: w.display_name,
      ai_skills: (w.ai_skills || []).slice(0, 15),
      ai_tools: (w.ai_tools || []).slice(0, 15),
      ai_experience_level: w.ai_experience_level,
      badge_level: w.badge_level,
      hourly_rate_ksh: w.hourly_rate_ksh || 0,
      rating: w.rating || 5,
      previous_ai_projects: w.previous_ai_projects || 0,
      portfolio_count: w.portfolio_count || 0,
      availability: w.availability,
      location: w.location || '',
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Rank these AI professionals (0-100) for the job.\nJob: ${JSON.stringify(compactJob)}\nWorkers: ${JSON.stringify(compactWorkers)}`,
      system_instruction:
        'You are the KaziSphere AI Talent Matching Engine. Score each worker accurately based on AI skills, tools, verification badge, portfolio depth, rating, availability, and budget fit. Keep reason <= 14 words.',
      generation_config: { thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json', schema },
      store: false,
    });

    const parsed = JSON.parse((interaction as { output_text?: string }).output_text || '{}') as {
      rankings?: { workerId?: string; aiScore?: number; reason?: string }[];
    };
    const byId = new Map((parsed.rankings || []).map((r) => [String(r.workerId || ''), r]));

    const blended = baseScored
      .map((item) => {
        const aiRank = byId.get(item.worker_id);
        if (!aiRank) return item;
        const aiScore = Math.max(0, Math.min(100, Math.round(Number(aiRank.aiScore || 0))));
        const score = Math.min(99, Math.max(15, Math.round(item.score * 0.5 + aiScore * 0.5)));
        return {
          ...item,
          score,
          reasons: [String(aiRank.reason || '').slice(0, 140), ...item.reasons].filter(Boolean).slice(0, 3),
        };
      })
      .sort((a, b) => b.score - a.score);

    res.json({ source: 'gemini', matches: blended });
  } catch (err) {
    console.warn('[ai/match-workers] Gemini fallback to heuristic:', err instanceof Error ? err.message : err);
    baseScored.sort((a, b) => b.score - a.score);
    res.json({ source: 'heuristic', matches: baseScored });
  }
});

app.post('/api/ai/recommend-jobs', express.json({ limit: '256kb' }), requireAuth, async (req: AuthedRequest, res: Response) => {
  const body = (req.body || {}) as {
    worker?: Partial<AiWorkerProfile>;
    jobs?: Job[];
  };
  const rawWorker = body.worker || {};
  const worker: AiWorkerProfile = {
    worker_id: rawWorker.worker_id || req.authUser?.uid || 'anon',
    display_name: rawWorker.display_name || '',
    username: rawWorker.username || '',
    headline: rawWorker.headline || '',
    bio: rawWorker.bio || '',
    ai_skills: rawWorker.ai_skills || [],
    ai_tools: rawWorker.ai_tools || [],
    ai_experience_level: rawWorker.ai_experience_level || 'INTERMEDIATE',
    badge_level: rawWorker.badge_level || 'NONE',
    location: rawWorker.location || 'Remote (Kenya)',
    availability: rawWorker.availability || 'AVAILABLE',
    hourly_rate_ksh: rawWorker.hourly_rate_ksh || 0,
    rating: rawWorker.rating || 5,
    jobs_completed: rawWorker.jobs_completed || 0,
    previous_ai_projects: rawWorker.previous_ai_projects || 0,
    portfolio_count: rawWorker.portfolio_count || 0,
    is_featured: Boolean(rawWorker.is_featured),
    updated_at: rawWorker.updated_at || new Date().toISOString(),
  };

  const jobs = Array.isArray(body.jobs) ? body.jobs.slice(0, 30) : [];
  if (jobs.length === 0) {
    res.json({ source: 'heuristic', recommendations: [] });
    return;
  }

  const baseScored = jobs.map((job) => {
    const base = computeAiJobRecommendationScore(job, worker);
    return {
      jobId: job.id,
      score: base.score,
      reasons: base.reasons,
    };
  });

  const ai = getGeminiClient();
  if (!ai) {
    baseScored.sort((a, b) => b.score - a.score);
    res.json({ source: 'heuristic', recommendations: baseScored });
    return;
  }

  try {
    const schema = {
      type: 'object',
      properties: {
        recommendations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              jobId: { type: 'string' },
              aiScore: { type: 'number' },
              reason: { type: 'string' },
            },
            required: ['jobId', 'aiScore', 'reason'],
          },
        },
      },
      required: ['recommendations'],
    };

    const compactWorker = {
      ai_skills: (worker.ai_skills || []).slice(0, 20),
      ai_tools: (worker.ai_tools || []).slice(0, 20),
      ai_experience_level: worker.ai_experience_level,
      badge_level: worker.badge_level,
      location: worker.location,
      hourly_rate_ksh: worker.hourly_rate_ksh,
    };

    const compactJobs = jobs.slice(0, 20).map((j) => ({
      id: j.id,
      title: String(j.title || '').slice(0, 120),
      subcategory: String(j.subcategory || '').slice(0, 80),
      requiredSkills: (j.requiredSkills || []).slice(0, 12),
      aiToolsRequired: (j.aiToolsRequired || []).slice(0, 12),
      aiDifficultyLevel: j.aiDifficultyLevel || 'INTERMEDIATE',
      paymentPerWorker: j.paymentPerWorker,
      location: j.location,
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Score these AI & Automation jobs (0-100) for the worker.\nWorker: ${JSON.stringify(compactWorker)}\nJobs: ${JSON.stringify(compactJobs)}`,
      system_instruction:
        'You are the KaziSphere AI Job Recommendation Engine. Rank jobs objectively by skill/tool match, difficulty fit, and pay. Keep reason <= 14 words.',
      generation_config: { thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json', schema },
      store: false,
    });

    const parsed = JSON.parse((interaction as { output_text?: string }).output_text || '{}') as {
      recommendations?: { jobId?: string; aiScore?: number; reason?: string }[];
    };
    const byId = new Map((parsed.recommendations || []).map((r) => [String(r.jobId || ''), r]));

    const blended = baseScored
      .map((item) => {
        const aiRec = byId.get(item.jobId);
        if (!aiRec) return item;
        const aiScore = Math.max(0, Math.min(100, Math.round(Number(aiRec.aiScore || 0))));
        const score = Math.min(99, Math.max(15, Math.round(item.score * 0.5 + aiScore * 0.5)));
        return {
          ...item,
          score,
          reasons: [String(aiRec.reason || '').slice(0, 140), ...item.reasons].filter(Boolean).slice(0, 3),
        };
      })
      .sort((a, b) => b.score - a.score);

    res.json({ source: 'gemini', recommendations: blended });
  } catch (err) {
    console.warn('[ai/recommend-jobs] Gemini fallback to heuristic:', err instanceof Error ? err.message : err);
    baseScored.sort((a, b) => b.score - a.score);
    res.json({ source: 'heuristic', recommendations: baseScored });
  }
});

app.post('/api/ai/verify-assessment', express.json({ limit: '64kb' }), requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body || {}) as {
    badgeLevel?: unknown;
    answers?: Record<string, unknown>;
  };
  const badgeLevel = String(body.badgeLevel || '') as AiBadgeLevel;
  const track = AI_ASSESSMENT_TRACKS.find((t) => t.badgeLevel === badgeLevel);
  if (!track) {
    res.status(400).json({ error: 'Unknown AI verification track.' });
    return;
  }

  const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
  let correct = 0;
  for (const q of track.questions) {
    const selected = Number(answers[q.id]);
    if (Number.isInteger(selected) && selected === q.correctIndex) {
      correct++;
    }
  }
  const total = track.questions.length;
  const score = total > 0 ? Math.round((correct / total) * 100) : 0;
  const passed = score >= AI_PASSING_SCORE_PERCENT;

  res.json({
    badgeLevel,
    correct,
    total,
    score,
    passingScore: AI_PASSING_SCORE_PERCENT,
    passed,
  });
});

async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KaziSphere server listening on http://localhost:${PORT} (storage: ${USE_S3 ? 's3' : 'local'})`);
  });
}

void startServer();
