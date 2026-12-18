// ─── Site ───────────────────────────────────────────────────────────
export const BASE_URL = "https://www.saeco-remont.com.ua";
export const TIMEZONE = "Europe/Kyiv";

// ─── Validation ─────────────────────────────────────────────────────
/** E.164-ish: optional leading +, 10-15 digits, no leading zero. */
export const PHONE_REGEX = /^\+?[1-9]\d{9,14}$/;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72; // bcrypt truncates at 72 bytes; also bounds hashing cost
export const MIN_NAME_LENGTH = 2;
export const MAX_NAME_LENGTH = 100;

// ─── Auth / security ────────────────────────────────────────────────
export const BCRYPT_SALT_ROUNDS = 12;
export const OTP_LENGTH = 6;
export const OTP_PURPOSES = ["register", "forgot-password"] as const;
export const OTP_EXPIRY_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
/** How long a verified OTP may be exchanged for registration / password reset. */
export const OTP_VERIFIED_TTL_MS = 30 * 60 * 1000;
export const ACTIVATION_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

/** Per-namespace limits. Identifier is an IP, a phone, a user phone or a job token depending on the namespace. */
export const RATE_LIMITS = {
    login: { max: 10, windowMs: 15 * 60_000 },
    "send-otp": { max: 3, windowMs: 15 * 60_000 },
    "send-otp-phone": { max: 3, windowMs: 15 * 60_000 },
    "verify-otp": { max: 10, windowMs: 15 * 60_000 },
    register: { max: 5, windowMs: 60 * 60_000 },
    "reset-password": { max: 5, windowMs: 15 * 60_000 },
    activate: { max: 10, windowMs: 15 * 60_000 },
    "public-request-ip": { max: 5, windowMs: 60 * 60_000 },
    "public-request-phone": { max: 3, windowMs: 24 * 60 * 60_000 },
    "track-read": { max: 60, windowMs: 60_000 },
    "track-decision": { max: 10, windowMs: 15 * 60_000 },
    "jobs-read": { max: 240, windowMs: 60_000 },
    "jobs-write": { max: 60, windowMs: 60_000 },
    "admin-read": { max: 120, windowMs: 60_000 },
    "admin-write": { max: 60, windowMs: 60_000 },
} as const;
export type RateLimitNamespace = keyof typeof RATE_LIMITS;

export const SECURITY_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
} as const;
