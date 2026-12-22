import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "#/db";
import { account } from "#/db/schema";
import {
	auth,
	getKeycloakLogoutUrl,
	isKeycloakConfigured,
	isSimulationAuthAllowed,
} from "#/lib/auth";
import { zodValidator } from "#/lib/validation/schemas";
import {
	clearSessionCookies,
	getBetterAuthAccess,
	getBetterAuthSession,
	getSessionContext,
	requireSession,
	setActiveFarmCookie,
	setSessionUserCookie,
} from "#/server/services/auth-session";
import { findSessionUser, loadState } from "#/server/services/store";

export const getSessionFn = createServerFn({ method: "GET" }).handler(
	async () => {
		return await getSessionContext();
	},
);

export const getAuthConfigFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { session: baSession, accessError } = await getBetterAuthAccess();
		let deactivatedNotice = false;
		if (baSession?.user && !accessError) {
			const matched = await findSessionUser(
				baSession.user.id,
				baSession.user.email,
			);
			if (matched && !matched.isActive) {
				deactivatedNotice = true;
			}
		}
		return {
			keycloakEnabled: isKeycloakConfigured(),
			simulationAllowed: isSimulationAuthAllowed(),
			deactivatedNotice,
			accessError,
		};
	},
);

export const listDemoAccountsFn = createServerFn({ method: "GET" }).handler(
	async () => {
		if (!isSimulationAuthAllowed()) {
			return [];
		}
		const state = await loadState();
		return state.users.map((u) => {
			const firstAssignment = state.farmAssignments.find(
				(a) => a.userId === u.id,
			);
			return {
				id: u.id,
				name: u.name,
				email: u.email,
				isActive: u.isActive,
				role: firstAssignment?.role ?? "field_officer",
			};
		});
	},
);

export const loginDemoFn = createServerFn({ method: "POST" })
	.validator(zodValidator(z.object({ userId: z.string().min(1) })))
	.handler(async ({ data }) => {
		if (!isSimulationAuthAllowed()) {
			throw new Error(
				"Mode simulasi dinonaktifkan. Silakan masuk melalui SSO Keycloak.",
			);
		}
		const state = await loadState();
		const target = state.users.find((u) => u.id === data.userId);
		if (!target) {
			throw new Error("Akun karyawan tidak ditemukan.");
		}
		if (!target.isActive) {
			throw new Error("Akun karyawan sedang dinonaktifkan oleh admin.");
		}
		setSessionUserCookie(target.id);
		const firstAssignment = state.farmAssignments.find(
			(a) => a.userId === target.id,
		);
		if (firstAssignment) {
			setActiveFarmCookie(firstAssignment.farmId);
		}
		return await getSessionContext();
	});

export const selectFarmFn = createServerFn({ method: "POST" })
	.validator(zodValidator(z.object({ farmId: z.string().min(1) })))
	.handler(async ({ data }) => {
		const ctx = await requireSession();
		const hasAccess = ctx.assignments.some((a) => a.farm.id === data.farmId);
		if (!hasAccess) {
			throw new Error("Anda tidak memiliki penugasan di kebun tersebut.");
		}
		setActiveFarmCookie(data.farmId);
		return await getSessionContext();
	});

export const logoutFn = createServerFn({ method: "POST" }).handler(async () => {
	let redirectUrl: string | null = null;
	const baSession = await getBetterAuthSession();

	if (baSession?.user) {
		let idTokenHint: string | null = null;
		const db = getDb();
		if (db) {
			const rows = await db
				.select({ idToken: account.idToken })
				.from(account)
				.where(
					and(
						eq(account.userId, baSession.user.id),
						eq(account.providerId, "keycloak"),
					),
				)
				.limit(1);
			idTokenHint = rows[0]?.idToken ?? null;
		}

		await auth.api.signOut({ headers: getRequestHeaders() });

		if (isKeycloakConfigured()) {
			redirectUrl = getKeycloakLogoutUrl(idTokenHint);
		}
	}

	clearSessionCookies();
	return { ok: true, redirectUrl };
});
