import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth, keycloak } from "better-auth/plugins/generic-oauth";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { getDb } from "#/db";
import * as schema from "#/db/schema";
import { getKeycloakUserInfo } from "#/server/services/keycloak-access";

import {
	isKeycloakConfigured,
	KEYCLOAK_ACCESS_DENIED,
	KEYCLOAK_ACCESS_UNAVAILABLE,
	validateAuthConfig,
} from "./auth-config";

export { isSimulationAuthAllowed } from "#/db/runtime";
export { isKeycloakConfigured } from "./auth-config";

const db = getDb();

validateAuthConfig();

export function getKeycloakLogoutUrl(
	idTokenHint?: string | null,
): string | null {
	const issuer = process.env.KEYCLOAK_ISSUER?.trim().replace(/\/$/, "");
	const clientId = process.env.KEYCLOAK_CLIENT_ID?.trim();
	if (!issuer || !clientId) return null;

	const baseUrl = (
		process.env.BETTER_AUTH_URL?.trim() || "http://localhost:3000"
	).replace(/\/$/, "");
	const params = new URLSearchParams({
		client_id: clientId,
		post_logout_redirect_uri: `${baseUrl}/login`,
	});
	if (idTokenHint) {
		params.set("id_token_hint", idTokenHint);
	}
	return `${issuer}/protocol/openid-connect/logout?${params.toString()}`;
}

const keycloakPlugins = isKeycloakConfigured()
	? [
			genericOAuth({
				config: [
					{
						...keycloak({
							clientId: process.env.KEYCLOAK_CLIENT_ID?.trim() ?? "",
							clientSecret: process.env.KEYCLOAK_CLIENT_SECRET?.trim() ?? "",
							issuer: process.env.KEYCLOAK_ISSUER?.trim() ?? "",
						}),
						getUserInfo: getKeycloakUserInfo,
					},
				],
			}),
		]
	: [];

export const auth = betterAuth({
	...(db
		? {
				database: drizzleAdapter(db, {
					provider: "pg",
					schema,
				}),
			}
		: {}),
	account: {
		accountLinking: {
			enabled: true,
			trustedProviders: ["keycloak"],
		},
	},
	user: {
		validateUserInfo({ source }) {
			if (source.oauth?.providerId !== "keycloak") return;
			const accessError = source.oauth.profile?.psmAccessError;
			if (accessError === null) return;
			return {
				error:
					accessError === KEYCLOAK_ACCESS_UNAVAILABLE
						? KEYCLOAK_ACCESS_UNAVAILABLE
						: KEYCLOAK_ACCESS_DENIED,
			};
		},
	},
	emailAndPassword: {
		enabled: false,
	},
	plugins: [...keycloakPlugins, tanstackStartCookies()],
});
