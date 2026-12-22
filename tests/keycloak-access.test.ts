import { exportJWK, generateKeyPair, SignJWT } from "jose";
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { createSeedState } from "#/db/seed-data";
import { KEYCLOAK_ACCESS_DENIED } from "#/lib/auth-config";
import {
	getSessionContext,
	requireFarmRole,
} from "#/server/services/auth-session";
import {
	checkKeycloakAccess,
	getKeycloakUserInfo,
} from "#/server/services/keycloak-access";

const mocks = vi.hoisted(() => ({
	request: vi.fn(),
	getSession: vi.fn(),
	listUserAccounts: vi.fn(),
	getAccessToken: vi.fn(),
	findSessionUser: vi.fn(),
	loadSessionFarms: vi.fn(),
}));

vi.mock("@tanstack/react-start/server", () => ({
	getRequest: mocks.request,
	getRequestHeaders: () => mocks.request().headers,
	getCookie: () => undefined,
}));
vi.mock("#/lib/auth", () => ({
	auth: { api: mocks },
	isKeycloakConfigured: () => true,
	isSimulationAuthAllowed: () => false,
}));
vi.mock("#/server/services/store", () => ({ findSessionUser: mocks.findSessionUser, loadSessionFarms: mocks.loadSessionFarms }));

const issuer = "https://sso.example.test/realms/demo";
const clientId = "psm-web";
const subject = "pegawai-keycloak";
const mappedRole = { [clientId]: { roles: ["akses"] } };
const seed = createSeedState();
let keyPair: Awaited<ReturnType<typeof generateKeyPair>>;
let keySet: { keys: object[] };

function signToken(
	resourceAccess: unknown,
	azp = clientId,
	expiresAt: string | number = "5m",
) {
	return new SignJWT({ typ: "Bearer", azp, resource_access: resourceAccess })
		.setProtectedHeader({ alg: "RS256", kid: "psm-test" })
		.setIssuer(issuer)
		.setSubject(subject)
		.setExpirationTime(expiresAt)
		.sign(keyPair.privateKey);
}

beforeAll(async () => {
	keyPair = await generateKeyPair("RS256");
	keySet = {
		keys: [{ ...(await exportJWK(keyPair.publicKey)), kid: "psm-test" }],
	};
});

beforeEach(() => {
	vi.stubEnv("KEYCLOAK_ISSUER", issuer);
	vi.stubEnv("KEYCLOAK_CLIENT_ID", clientId);
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url) => {
			if (String(url) === `${issuer}/protocol/openid-connect/certs`) {
				return Response.json(keySet);
			}
			if (String(url) === `${issuer}/protocol/openid-connect/userinfo`) {
				return Response.json({ sub: subject, email: "pegawai@example.test" });
			}
			throw new Error(`Permintaan tidak terduga ${url}`);
		}),
	);
	mocks.request.mockReturnValue(new Request("https://kebun.example.test/stok"));
	mocks.getSession.mockResolvedValue({ user: seed.users[0] });
	mocks.listUserAccounts.mockResolvedValue([
		{ providerId: "keycloak", id: "akun-psm", accountId: subject },
	]);
	mocks.findSessionUser.mockResolvedValue(seed.users[0]);
	mocks.loadSessionFarms.mockImplementation(async (id: string, admin: boolean) =>
		admin ? seed.farms.map(farm => ({ farm, role: "admin" })) :
		seed.farmAssignments.filter(row => row.userId === id).map(row => ({ farm: seed.farms.find(f => f.id === row.farmId), role: row.role }))
	);
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("Access requirements for the PSM Keycloak client", () => {
	it("accepts a valid token with the PSM client role", async () => {
		const accessToken = await signToken(mappedRole);
		await expect(getKeycloakUserInfo({ accessToken })).resolves.toMatchObject({
			sub: subject,
			psmAccessError: null,
		});
	});

	it.each([
		undefined,
		{},
		{ "client-lain": { roles: ["akses"] } },
	])("rejects a token without the required PSM client role", async (role) => {
		const accessToken = await signToken(role);
		await expect(getKeycloakUserInfo({ accessToken })).resolves.toMatchObject({
			psmAccessError: KEYCLOAK_ACCESS_DENIED,
		});
	});

	it("rejects an incorrect subject, an expired token, and a token for another client", async () => {
		await expect(
			checkKeycloakAccess(await signToken(mappedRole), "pegawai-lain"),
		).resolves.toBe(KEYCLOAK_ACCESS_DENIED);
		await expect(
			checkKeycloakAccess(await signToken(mappedRole, clientId, 1), subject),
		).resolves.toBe(KEYCLOAK_ACCESS_DENIED);
		await expect(
			checkKeycloakAccess(await signToken(mappedRole, "client-lain"), subject),
		).resolves.toBe(KEYCLOAK_ACCESS_DENIED);
	});

	it("rejects an existing session without client access even with a farm assignment", async () => {
		mocks.getAccessToken.mockResolvedValue({
			accessToken: await signToken({}),
		});
		await expect(getSessionContext()).resolves.toBeNull();
		await expect(requireFarmRole(["field_officer"])).rejects.toThrow(
			"Sesi berakhir",
		);
		expect(mocks.findSessionUser).not.toHaveBeenCalled();
	});

	it("gives the mapped PSM admin access to every farm and operation", async () => {
		mocks.getAccessToken.mockResolvedValue({ accessToken: await signToken({ [clientId]: { roles: ["admin"] } }) });
		await expect(requireFarmRole(["recording_officer"])).resolves.toMatchObject({
			isAdmin: true,
			activeRole: "admin",
			assignments: seed.farms.map((farm) => ({ farm, role: "admin" })),
		});
	});

	it("ignores the legacy database admin assignment and admin roles on another client", async () => {
		mocks.loadSessionFarms.mockResolvedValueOnce([{ farm: seed.farms[0], role: "dtds" }]);
		mocks.getAccessToken.mockResolvedValue({ accessToken: await signToken({
			...mappedRole, "another-client": { roles: ["admin"] },
		}) });
		await expect(getSessionContext()).resolves.toMatchObject({ isAdmin: false, assignments: [], activeRole: null });
	});

	it("reports an unavailable session service without treating the visitor as signed out", async () => {
		mocks.getSession.mockRejectedValueOnce(new Error("session unavailable"));
		await expect(getSessionContext()).rejects.toThrow("session unavailable");
		expect(mocks.findSessionUser).not.toHaveBeenCalled();
	});

	it("uses the farm assignment after verifying the access token", async () => {
		mocks.getAccessToken.mockResolvedValue({
			accessToken: await signToken(mappedRole),
		});
		await expect(requireFarmRole(["field_officer"])).resolves.toMatchObject({
			activeRole: "field_officer",
		});
		expect(mocks.getAccessToken).toHaveBeenCalledWith(
			expect.objectContaining({
				body: { accountId: "akun-psm" },
			}),
		);
	});
});
