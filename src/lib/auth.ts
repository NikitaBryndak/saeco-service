import type { AuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import User from "@/models/user";
import { connectToDatabase } from "@/lib/mongodb";
import { checkRateLimit } from "@/lib/rate-limit";
import { BCRYPT_SALT_ROUNDS, RATE_LIMITS, SESSION_MAX_AGE_S } from "@/config/constants";
import { getRoleBySlug } from "@/lib/role-cache";
import { allowedPagesForRole } from "@/lib/role-eval";
import { normalizePhone } from "@/lib/phone";

interface DbUser {
    _id: { toString: () => string };
    password?: string;
    phoneNumber: string;
    role?: string;
    name?: string | null;
    active?: boolean;
}

// Compared when the user does not exist so the response time does not reveal whether a phone is registered.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hash("not-a-real-password", BCRYPT_SALT_ROUNDS));

export const authOptions: AuthOptions = {
    providers: [
        CredentialsProvider({
            name: "credentials",
            credentials: {},
            async authorize(credentials) {
                try {
                    const { phoneNumber, password } = (credentials ?? {}) as { phoneNumber?: unknown; password?: unknown };
                    // Normalize before rate limiting + lookup so formatted inputs share one limiter bucket.
                    const phone = normalizePhone(phoneNumber);
                    if (!phone || typeof password !== "string" || !password) return null;

                    const limit = await checkRateLimit("login", phone, RATE_LIMITS.login.max, RATE_LIMITS.login.windowMs);
                    if (!limit.allowed) return null;

                    await connectToDatabase();
                    const user = (await User.findOne({ phoneNumber: phone }).lean()) as DbUser | null;
                    // Pending accounts (no password) can only enter through the activation link.
                    const matches = await bcrypt.compare(password, user?.password ?? (await getDummyHash()));
                    if (!user || !user.password || !matches || user.active === false) return null;

                    return { id: user._id.toString(), phoneNumber: user.phoneNumber, role: user.role ?? "client", name: user.name ?? null };
                } catch (error) {
                    console.error("Auth error:", error);
                    return null;
                }
            },
        }),
    ],
    callbacks: {
        async jwt({ token, user }) {
            if (user) {
                token.role = user.role;
                token.name = user.name ?? null;
                token.phoneNumber = user.phoneNumber;
            }
            // Re-read role and status so access changes (role edit, deactivation) propagate before the session expires.
            if (token.phoneNumber) {
                try {
                    await connectToDatabase();
                    const db = (await User.findOne({ phoneNumber: token.phoneNumber }, { role: 1, name: 1, active: 1 }).lean()) as
                        | { role?: string; name?: string; active?: boolean }
                        | null;
                    if (!db || db.active === false) {
                        token.disabled = true;
                        token.allowedPages = [];
                    } else {
                        token.disabled = false;
                        token.role = db.role ?? "client";
                        token.name = db.name ?? null;
                        token.allowedPages = allowedPagesForRole(await getRoleBySlug(token.role));
                    }
                } catch {
                    // Keep the existing token on a transient DB error instead of locking everyone out.
                }
            }
            return token;
        },
        async session({ session, token }) {
            if (session.user) {
                session.user.role = token.role ?? "client";
                session.user.allowedPages = token.allowedPages ?? [];
                session.user.phoneNumber = token.phoneNumber ?? "";
                session.user.disabled = token.disabled ?? false;
                session.user.name = (token.name as string | null | undefined) ?? null;
            }
            return session;
        },
    },
    session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_S },
    secret: process.env.NEXTAUTH_SECRET,
    pages: { signIn: "/login", error: "/login" },
};
