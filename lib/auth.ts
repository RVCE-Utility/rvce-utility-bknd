import { NextRequest, NextResponse } from "next/server";
import { jwtVerify, importJWK } from "jose";
// Auth0 domain and audience from your Auth0 application
const AUTH0_DOMAIN = process.env.AUTH0_DOMAIN || "";
const AUTH0_AUDIENCE = process.env.AUTH0_AUDIENCE || "";

export async function validateAuth0Token(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return {
        isValid: false,
        error: "Missing or invalid authorization header",
      };
    }
    const token = authHeader.split(" ")[1];
    if (!token) return { isValid: false, error: "No token provided" };

    // Decode token header to get kid
    // jose's decodeJwt only decodes payload, so decode header manually
    const base64Url = token.split(".")[0];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const headerJson = Buffer.from(base64, "base64").toString("utf8");
    const header = JSON.parse(headerJson) as { kid?: string };
    const kid = header.kid;

    // Fetch JWKS
    const jwksResponse = await fetch(
      `https://${AUTH0_DOMAIN}/.well-known/jwks.json`
    );
    const jwks = await jwksResponse.json();

    // Find the correct signing key
    const signingKey = jwks.keys.find(
      (key: { kid?: string }) => key.kid === kid
    );
    if (!signingKey) return { isValid: false, error: "Signing key not found" };

    const publicKey = await importJWK(signingKey);

    const { payload } = await jwtVerify(token, publicKey, {
      issuer: `https://${AUTH0_DOMAIN}/`,
      audience: [AUTH0_AUDIENCE, `https://${AUTH0_DOMAIN}/userinfo`],
    });

    return { isValid: true, payload };
  } catch (error) {
    console.error("Token validation error:", error);
    return { isValid: false, error: "Invalid token" };
  }
}

interface Identity {
  email: string;
  verified: boolean;
}

// ponytail: per-instance cache; put the email in the access token with an
// Auth0 Action if /userinfo rate limits ever become a problem.
const identities = new Map<string, { identity: Identity; expires: number }>();
const IDENTITY_TTL = 10 * 60 * 1000;

/**
 * The email Auth0 holds for this token's owner. Never trust an email from the
 * request body or URL. Call only on routes where middleware validated the token.
 */
export async function getIdentity(req: NextRequest): Promise<Identity | null> {
  const authorization = req.headers.get("authorization");
  if (!authorization) return null;

  const cached = identities.get(authorization);
  if (cached && cached.expires > Date.now()) return cached.identity;

  try {
    const res = await fetch(`https://${AUTH0_DOMAIN}/userinfo`, {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`userinfo returned ${res.status}`);
    const profile = await res.json();
    if (typeof profile.email !== "string") return null;

    const identity = {
      email: profile.email,
      verified: profile.email_verified === true,
    };
    if (identities.size > 1000) identities.clear();
    identities.set(authorization, {
      identity,
      expires: Date.now() + IDENTITY_TTL,
    });
    return identity;
  } catch (error) {
    console.error("Identity lookup failed:", error);
    return null;
  }
}

/** For acting on someone's data: null when allowed, otherwise the response. */
export async function denyUnlessOwner(req: NextRequest, ownerEmail: string) {
  const deny = (message: string, status: number) =>
    NextResponse.json({ success: false, message }, { status });

  const me = await getIdentity(req);
  if (!me)
    return deny("Could not confirm your account. Please try again.", 503);
  if (!me.verified) return deny("Verify your email address first", 403);
  if (me.email.toLowerCase() !== ownerEmail.toLowerCase())
    return deny("This request belongs to someone else", 403);
  return null;
}

/**
 * For recording who submitted something. Falls back to the submitted email if
 * Auth0 is unreachable: the upload is already in Drive and failing here would
 * lose it silently. An admin reviews every upload before it is published.
 */
export async function submitterEmail(req: NextRequest, claimed: string) {
  const me = await getIdentity(req);
  if (!me) console.warn("Recording an unconfirmed submitter email");
  return me?.email ?? claimed;
}
