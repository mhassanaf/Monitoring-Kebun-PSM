import { isLocalRuntime } from "#/db/runtime";

export const KEYCLOAK_ACCESS_DENIED = "psm_access_denied";
export const KEYCLOAK_ACCESS_UNAVAILABLE = "psm_access_unavailable";

export function isKeycloakConfigured(): boolean {
	return Boolean(
		process.env.KEYCLOAK_ISSUER?.trim() &&
			process.env.KEYCLOAK_CLIENT_ID?.trim() &&
			process.env.KEYCLOAK_CLIENT_SECRET?.trim(),
	);
}

export function validateAuthConfig(): void {
	if (isLocalRuntime()) return;
	if (!isKeycloakConfigured()) {
		throw new Error("Konfigurasi SSO Keycloak belum lengkap.");
	}

	if (
		!process.env.BETTER_AUTH_URL?.trim() ||
		(process.env.BETTER_AUTH_SECRET?.trim().length ?? 0) < 32
	) {
		throw new Error(
			"BETTER_AUTH_URL dan BETTER_AUTH_SECRET (minimal 32 karakter) wajib diisi.",
		);
	}
}
