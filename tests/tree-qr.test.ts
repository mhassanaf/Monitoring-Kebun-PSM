import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSeedState } from "#/db/seed-data";
import { treePath, treeReturnPath } from "#/lib/tree-link";
import type { SessionContext } from "#/server/services/auth-session";
import {
	getSessionContext,
	setActiveFarmCookie,
} from "#/server/services/auth-session";
import { loadState } from "#/server/services/store";
import { labelOrigin } from "#/server/services/tree-label";
import { openScannedTree } from "#/server/services/tree-scan";

vi.mock("#/server/services/auth-session", () => ({
	getSessionContext: vi.fn(),
	setActiveFarmCookie: vi.fn(),
}));
vi.mock("#/server/services/store", () => ({ loadState: vi.fn() }));
vi.mock("#/db", () => ({ getDb: () => null }));

describe("QR labels and return paths", () => {
	afterEach(() => vi.unstubAllEnvs());
	it("encodes the label code as a single URL segment", () => {
		const path = treePath("Blok A-012");
		expect(path).toBe("/p/Blok%20A-012");
		expect(treeReturnPath(path)).toBe(path);
	});
	it("accepts only internal tree links as return paths", () => {
		for (const next of [
			"//example.org",
			"https://example.org",
			"/p/..",
			"/login",
			"/p/%zz",
			"/p/ABC?next=x",
			"/p/ABC#foo",
		]) {
			expect(treeReturnPath(next)).toBeUndefined();
		}
	});
	it("uses the configured print domain and requires HTTPS in staging", () => {
		vi.stubEnv("PSM_ENV", "staging");
		vi.stubEnv("APP_BASE_URL", "https://kebun.example.test/");
		expect(labelOrigin()).toBe("https://kebun.example.test");
		vi.stubEnv("APP_BASE_URL", "http://kebun.example.test");
		expect(labelOrigin).toThrow("HTTPS");
	});
});

describe("Access through a phone camera", () => {
	const state = createSeedState();
	const [activeFarm, targetFarm] = state.farms;
	const tree = state.trees.find((t) => t.code === "CWD-B01-001")!;
	const session: SessionContext = {
		user: state.users[0],
		activeFarm,
		activeRole: "field_officer",
		isAdmin: false,
		assignments: [
			{ farm: activeFarm, role: "field_officer" },
			{ farm: targetFarm, role: "field_officer" },
		],
	};
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(getSessionContext).mockResolvedValue(session);
		vi.mocked(loadState).mockResolvedValue(state);
	});
	it("preserves the code when redirecting to login before reading tree data", async () => {
		vi.mocked(getSessionContext).mockResolvedValue(null);
		const result = await openScannedTree(tree.code);
		expect(result.status).toBe(302);
		expect(
			new URL(
				result.headers.get("location")!,
				"https://kebun.test",
			).searchParams.get("next"),
		).toBe(treePath(tree.code));
		expect(loadState).not.toHaveBeenCalled();
	});
	it("opens the tree and selects its assigned farm", async () => {
		const response = await openScannedTree(tree.code);
		expect(response.headers.get("location")).toBe("/pohon/" + tree.id);
		expect(setActiveFarmCookie).toHaveBeenCalledWith(targetFarm.id);
	});
	it("denies access to other farms and to farms with revoked assignments", async () => {
		vi.mocked(getSessionContext).mockResolvedValue({
			...session,
			activeFarm: targetFarm,
			assignments: [session.assignments[0]],
		});
		const denied = await openScannedTree(tree.code);
		const missing = await openScannedTree("UNKNOWN-000");
		expect(denied.status).toBe(404);
		expect(missing.status).toBe(404);
		expect(await denied.text()).toBe(await missing.text());
		expect(setActiveFarmCookie).not.toHaveBeenCalled();
	});
	it("checks the role at the target farm and matches the exact code", async () => {
		vi.mocked(getSessionContext).mockResolvedValue({
			...session,
			assignments: [
				session.assignments[0],
				{ farm: targetFarm, role: "management" },
			],
		});
		expect((await openScannedTree(tree.code)).status).toBe(404);
		vi.mocked(getSessionContext).mockResolvedValue(session);
		expect((await openScannedTree("CWD-B01")).status).toBe(404);
		expect(setActiveFarmCookie).not.toHaveBeenCalled();
	});
});
