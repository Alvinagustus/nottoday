import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { getEnv } from './env';
import { isLeaderRole } from '../../src/shared/role-utils';

const LEGACY_ROOM_PASSCODE_PREFIX = 'nottoday:room:v1:';
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const SCRYPT_PREFIX = 'scrypt$';

export { isLeaderRole };

function sha256Buffer(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Constant-time string comparison via SHA-256 digests so mismatched lengths
 * never leak timing information or throw RangeError in timingSafeEqual.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

/**
 * Salted scrypt password KDF for Team Room passcodes.
 * Format: scrypt$<16-byte-salt-hex>$<32-byte-derived-key-hex>
 */
export function hashRoomPasscode(passcode: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(passcode.trim(), salt, 32).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export function verifyRoomPasscodeHash(
  stored: string | null | undefined,
  provided: string | null | undefined
): boolean {
  const expected = stored?.trim();
  if (!expected) {
    return true;
  }
  const candidate = provided?.trim();
  if (!candidate) {
    return false;
  }
  if (expected.startsWith(SCRYPT_PREFIX)) {
    const parts = expected.split('$');
    if (parts.length !== 3 || !parts[1] || !parts[2]) {
      return false;
    }
    const derived = scryptSync(candidate, parts[1], 32);
    const expectedBuf = Buffer.from(parts[2], 'hex');
    if (derived.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(derived, expectedBuf);
  }
  if (SHA256_HEX_RE.test(expected)) {
    const legacyHash = createHash('sha256')
      .update(`${LEGACY_ROOM_PASSCODE_PREFIX}${candidate}`, 'utf8')
      .digest('hex');
    return timingSafeStringEqual(legacyHash, expected.toLowerCase());
  }
  // Legacy plaintext fallback for any pre-existing row
  return timingSafeStringEqual(candidate, expected);
}

// ============================================================================
// Signed Member Session Token (HMAC-SHA256)
// ============================================================================

export interface MemberTokenPayload {
  slug: string;
  memberName: string;
  memberRole: string;
  iat: number;
  exp: number;
}

const SESSION_TTL_SEC = 30 * 24 * 60 * 60; // 30 days (covers full hackathon + post-event judging)

export class MissingSigningSecretError extends Error {
  readonly code = 'SERVICE_MISCONFIGURED';
  constructor(
    message = 'SESSION_SECRET environment variable is required in production.'
  ) {
    super(message);
    this.name = 'MissingSigningSecretError';
  }
}

export function isProductionRuntime(
  envGet: (key: string) => string | undefined = getEnv
): boolean {
  return envGet('CONTEXT')?.trim() === 'production';
}

function resolveSigningSecret(envGet: (key: string) => string | undefined = getEnv): string {
  const configured = envGet('SESSION_SECRET')?.trim();
  if (configured) {
    return configured;
  }
  if (isProductionRuntime(envGet)) {
    throw new MissingSigningSecretError();
  }
  const adminPass = envGet('ADMIN_PASSCODE')?.trim();
  if (adminPass) {
    return adminPass;
  }
  // Local dev/test only: derive a consistent per-machine secret across isolated Netlify Function bundles
  const localAnchor = envGet('NETLIFY_DB_URL')?.trim() || process.cwd();
  return createHash('sha256')
    .update(`nottoday-local-session:${localAnchor}`, 'utf8')
    .digest('hex');
}

export function signMemberSessionToken(
  claims: { slug: string; memberName: string; memberRole: string },
  envGet?: (key: string) => string | undefined
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: MemberTokenPayload = {
    slug: claims.slug.trim().toLowerCase(),
    memberName: claims.memberName.trim(),
    memberRole: claims.memberRole.trim().toUpperCase(),
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', resolveSigningSecret(envGet))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyMemberSessionToken(
  token: string | null | undefined,
  envGet?: (key: string) => string | undefined
): MemberTokenPayload | null {
  const raw = token?.trim();
  if (!raw) return null;
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0 || dotIdx === raw.length - 1) return null;
  const encoded = raw.slice(0, dotIdx);
  const providedSig = raw.slice(dotIdx + 1);
  const expectedSig = createHmac('sha256', resolveSigningSecret(envGet))
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringEqual(providedSig, expectedSig)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as Partial<MemberTokenPayload>;
    if (
      typeof parsed.slug !== 'string' ||
      typeof parsed.memberName !== 'string' ||
      typeof parsed.memberRole !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      slug: parsed.slug,
      memberName: parsed.memberName,
      memberRole: parsed.memberRole,
      iat: typeof parsed.iat === 'number' ? parsed.iat : 0,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// Room PIN Failed-Attempt Rate Limiter (sliding window per client+slug)
// ============================================================================

const PIN_WINDOW_MS = 5 * 60 * 1000;
const PIN_MAX_FAILURES = 8;
const pinFailureMap = new Map<string, number[]>();

export function getClientRateKey(req: Request, slug: string): string {
  const ip =
    req.headers.get('x-nf-client-connection-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local';
  return `${ip}:${slug.toLowerCase()}`;
}

export function isPinRateLimited(key: string, now = Date.now()): boolean {
  const cutoff = now - PIN_WINDOW_MS;
  const recent = (pinFailureMap.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length === 0) {
    pinFailureMap.delete(key);
    return false;
  }
  pinFailureMap.set(key, recent);
  return recent.length >= PIN_MAX_FAILURES;
}

export function recordPinFailure(key: string, now = Date.now()): void {
  const cutoff = now - PIN_WINDOW_MS;
  const recent = (pinFailureMap.get(key) ?? []).filter((ts) => ts > cutoff);
  recent.push(now);
  pinFailureMap.set(key, recent);
}

export function clearPinFailures(key: string): void {
  pinFailureMap.delete(key);
}

/**
 * Shared sliding-window Room Passcode check with 429 rate limiting and 403 error response.
 * Returns null when authorized, or a ready-to-return 429/403 Response.
 */
export async function enforceRoomPasscodeRateLimit(
  req: Request,
  slug: string,
  verifyFn: (passcode: string | null) => Promise<{ found: boolean; authorized: boolean }>
): Promise<Response | null> {
  const rateKey = getClientRateKey(req, slug);
  if (isPinRateLimited(rateKey)) {
    return Response.json(
      {
        error: 'Too many incorrect Room Passcode attempts. Please wait a few minutes.',
        code: 'RATE_LIMITED',
      },
      { status: 429 }
    );
  }
  const auth = await verifyFn(req.headers.get('x-room-passcode'));
  if (auth.found && !auth.authorized) {
    recordPinFailure(rateKey);
    return Response.json(
      {
        error: 'This Team Room is protected. Enter the correct Room Passcode.',
        code: 'ROOM_PASSCODE_REQUIRED',
      },
      { status: 403 }
    );
  }
  if (auth.found && auth.authorized) {
    clearPinFailures(rateKey);
  }
  return null;
}
