import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { z } from "zod";
import {
	KEYCLOAK_ACCESS_DENIED,
	KEYCLOAK_ACCESS_UNAVAILABLE,
} from "#/lib/auth-config";

const requiredRole = "akses";
const userInfoSchema = z.object({
	sub: z.string().min(1),
	email: z.email(),
	email_verified: z
		.union([z.boolean(), z.literal("true"), z.literal("false")])
		.optional(),
	name: z.string().optional(),
	picture: z.string().optional(),
});
const clientRolesSchema = z.object({ roles: z.array(z.string()) });
const clientAccessSchema = z.record(z.string(), clientRolesSchema);

let signingKeys:
	| { issuer: string; resolve: ReturnType<typeof createRemoteJWKSet> }
	| undefined;

export async function getKeycloakClientAccess(
	accessToken: string | undefined,
	subject: string,
) {
	const issuer = process.env.KEYCLOAK_ISSUER?.trim().replace(/\/$/, "");
	const clientId = process.env.KEYCLOAK_CLIENT_ID?.trim();
	if (!issuer || !clientId)
		return { accessError: KEYCLOAK_ACCESS_UNAVAILABLE, isAdmin: false };
	if (!accessToken || !subject)
		return { accessError: KEYCLOAK_ACCESS_DENIED, isAdmin: false };

	try {
		if (signingKeys?.issuer !== issuer) {
			signingKeys = {
				issuer,
				resolve: createRemoteJWKSet(
					new URL(`${issuer}/protocol/openid-connect/certs`),
					{ timeoutDuration: 5000 },
				),
			};
		}
		const { payload } = await jwtVerify(accessToken, signingKeys.resolve, {
			issuer,
			subject,
			requiredClaims: ["exp"],
			algorithms: [
				"RS256",
				"RS384",
				"RS512",
				"PS256",
				"PS384",
				"PS512",
				"ES256",
				"ES384",
				"ES512",
				"EdDSA",
			],
		});
		const clientAccess = clientAccessSchema.safeParse(payload.resource_access);
		const roles = clientAccess.success
			? clientAccess.data[clientId]?.roles
			: undefined;
		if (
			payload.typ === "Bearer" &&
			payload.azp === clientId &&
			(roles?.includes(requiredRole) || roles?.includes("admin"))
		) {
			return { accessError: null, isAdmin: roles.includes("admin") };
		}
		return { accessError: KEYCLOAK_ACCESS_DENIED, isAdmin: false };
	} catch (error) {
		if (
			error instanceof errors.JWTInvalid ||
			error instanceof errors.JWTExpired ||
			error instanceof errors.JWTClaimValidationFailed ||
			error instanceof errors.JWSSignatureVerificationFailed ||
			error instanceof errors.JWSInvalid ||
			error instanceof errors.JOSEAlgNotAllowed
		) {
			return { accessError: KEYCLOAK_ACCESS_DENIED, isAdmin: false };
		}
		return { accessError: KEYCLOAK_ACCESS_UNAVAILABLE, isAdmin: false };
	}
}

export async function checkKeycloakAccess(
	accessToken: string | undefined,
	subject: string,
) {
	return (await getKeycloakClientAccess(accessToken, subject)).accessError;
}

export async function getKeycloakUserInfo({
	accessToken,
}: {
	accessToken?: string;
}) {
	const issuer = process.env.KEYCLOAK_ISSUER?.trim().replace(/\/$/, "");
	if (!issuer || !accessToken) return null;

	try {
		const response = await fetch(`${issuer}/protocol/openid-connect/userinfo`, {
			headers: { Authorization: `Bearer ${accessToken}` },
			redirect: "error",
			signal: AbortSignal.timeout(5000),
		});
		if (!response.ok) return null;
		const profile = userInfoSchema.safeParse(await response.json());
		if (!profile.success) return null;
		const { sub, email, email_verified, name, picture } = profile.data;
		return {
			id: sub,
			sub,
			email,
			emailVerified: email_verified === true || email_verified === "true",
			name: name ?? "",
			image: picture,
			psmAccessError: await checkKeycloakAccess(accessToken, sub),
		};
	} catch {
		return null;
	}
}
