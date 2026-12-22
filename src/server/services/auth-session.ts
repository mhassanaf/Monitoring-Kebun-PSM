import {
	deleteCookie,
	getCookie,
	getRequest,
	getRequestHeaders,
	setCookie,
} from "@tanstack/react-start/server";
import { isLocalRuntime } from "#/db/runtime";
import type { AppRole, FarmRow, UserRow } from "#/db/types";
import {
	auth,
	isKeycloakConfigured,
	isSimulationAuthAllowed,
} from "#/lib/auth";
import {
	KEYCLOAK_ACCESS_DENIED,
	KEYCLOAK_ACCESS_UNAVAILABLE,
} from "#/lib/auth-config";
import { getKeycloakClientAccess } from "./keycloak-access";
import { findSessionUser, loadSessionFarms } from "./store";

const USER_COOKIE = "psm_user_id";
const FARM_COOKIE = "psm_farm_id";
const IS_PROD = process.env.NODE_ENV === "production";

export interface SessionContext {
	user: UserRow;
	assignments: { farm: FarmRow; role: AppRole }[];
	activeFarm: FarmRow | null;
	isAdmin: boolean;
	activeRole: AppRole | null;
}

export async function getBetterAuthSession() {
	return auth.api.getSession({ headers: getRequestHeaders() });
}

async function loadBetterAuthAccess() {
	const session = await getBetterAuthSession();
	if (!session || !isKeycloakConfigured())
		return { session, isAdmin: false, accessError: null };

	try {
		const headers = getRequestHeaders();
		const accounts = (await auth.api.listUserAccounts({ headers })).filter(
			(account) => account.providerId === "keycloak",
		);
		if (accounts.length !== 1) {
			return { session, isAdmin: false, accessError: KEYCLOAK_ACCESS_DENIED };
		}
		const account = accounts[0];
		const { accessToken } = await auth.api.getAccessToken({
			body: { accountId: account.id },
			headers,
		});
		return {
			session,
			...(await getKeycloakClientAccess(accessToken, account.accountId)),
		};
	} catch {
		return {
			session,
			isAdmin: false,
			accessError: KEYCLOAK_ACCESS_UNAVAILABLE,
		};
	}
}

const accessByRequest = new WeakMap<
	Request,
	ReturnType<typeof loadBetterAuthAccess>
>();

export function getBetterAuthAccess() {
	const request = getRequest();
	const existing = accessByRequest.get(request);
	if (existing) return existing;
	const access = loadBetterAuthAccess();
	accessByRequest.set(request, access);
	return access;
}

export async function getSessionContext(): Promise<SessionContext | null> {
	const {
		session: baSession,
		accessError,
		isAdmin,
	} = await getBetterAuthAccess();
	if (accessError) return null;
	const simUserId = isSimulationAuthAllowed()
		? getCookie(USER_COOKIE)
		: undefined;
	const userId = baSession?.user.id ?? simUserId;
	const userEmail = baSession?.user.email ?? null;
	if (!userId) return null;
	const currentUser = await findSessionUser(
		userId,
		isLocalRuntime() ? userEmail : null,
	);
	if (!currentUser?.isActive) return null;
	const userAssignments = (
		await loadSessionFarms(currentUser.id, isAdmin)
	).flatMap(({ farm, role }) => (role === "dtds" ? [] : [{ farm, role }]));

	const farmCookieId = getCookie(FARM_COOKIE);
	const matched = farmCookieId
		? userAssignments.find((a) => a.farm.id === farmCookieId)
		: undefined;
	const active = matched ?? userAssignments[0] ?? null;

	return {
		user: currentUser,
		isAdmin,
		assignments: userAssignments,
		activeFarm: active?.farm ?? null,
		activeRole: active?.role ?? null,
	};
}

export function setSessionUserCookie(userId: string): void {
	setCookie(USER_COOKIE, userId, {
		path: "/",
		httpOnly: true,
		secure: IS_PROD,
		sameSite: "lax",
		maxAge: 60 * 60 * 24 * 7,
	});
}

export function setActiveFarmCookie(farmId: string): void {
	setCookie(FARM_COOKIE, farmId, {
		path: "/",
		httpOnly: true,
		secure: IS_PROD,
		sameSite: "lax",
		maxAge: 60 * 60 * 24 * 7,
	});
}

export function clearSessionCookies(): void {
	deleteCookie(USER_COOKIE, { path: "/" });
	deleteCookie(FARM_COOKIE, { path: "/" });
}

export async function requireSession(): Promise<SessionContext> {
	const ctx = await getSessionContext();
	if (!ctx) {
		throw new Error(
			"Sesi berakhir. Silakan masuk kembali dengan akun organisasi.",
		);
	}
	return ctx;
}

export async function requireAdmin() {
	const ctx = await requireSession();
	if (!ctx.isAdmin) throw new Error("Akses Admin diperlukan.");
	return ctx;
}

export async function requireFarmRole(
	allowedRoles: Exclude<AppRole, "admin">[],
): Promise<SessionContext & { activeFarm: FarmRow; activeRole: AppRole }> {
	const ctx = await requireSession();
	if (!ctx.activeFarm || !ctx.activeRole) {
		throw new Error("Silakan pilih kebun terlebih dahulu.");
	}
	if (ctx.activeRole !== "admin" && !allowedRoles.includes(ctx.activeRole)) {
		throw new Error("Peran Anda tidak memiliki akses ke tindakan ini.");
	}
	return {
		...ctx,
		activeFarm: ctx.activeFarm,
		activeRole: ctx.activeRole,
	};
}
