import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "#/db";
import {
	deleteMasterRecord,
	insertFarm,
	loadAdminHistory,
	loadState,
	removeFarmAssignment,
	saveFarmAssignment,
	setUserActiveStatus,
} from "#/server/services/store";

const backends = [{ name: "local", url: "" }];
if (process.env.PSM_TEST_DATABASE_URL)
	backends.push({ name: "postgres", url: process.env.PSM_TEST_DATABASE_URL });
describe.each(backends)("Admin access history ($name)", ({ url }) => {
	const actor = "demo-supervisor";
	const target = "demo-admin";
	let file: string;
	beforeEach(() => {
		file = join(tmpdir(), randomUUID() + ".json");
		vi.stubEnv("PSM_ENV", "local");
		vi.stubEnv("DATABASE_URL", url);
		vi.stubEnv("PSM_LOCAL_STORE_PATH", file);
	});
	afterEach(async () => {
		await closeDb();
		vi.unstubAllEnvs();
		await rm(file, { force: true });
	});
	it("records committed values even for concurrent submissions, retries and farm deletion", async () => {
		const farm = await insertFarm({
			code: randomUUID().slice(0, 8),
			name: "Demo " + randomUUID(),
			commodity: "Alpukat",
		});
		const input = {
			userId: target,
			farmId: farm.id,
			role: "management" as const,
		};
		const [assignment, duplicate] = await Promise.all([
			saveFarmAssignment(input, actor),
			saveFarmAssignment(input, actor),
		]);
		expect(assignment.id).toBe(duplicate.id);
		await expect(
			saveFarmAssignment({ ...input, role: "supervisor" }, "missing"),
		).rejects.toThrow();
		await saveFarmAssignment({ ...input, role: "supervisor" }, actor);
		await removeFarmAssignment(assignment.id, actor);
		await removeFarmAssignment(assignment.id, actor);
		await saveFarmAssignment(input, actor);
		await deleteMasterRecord({
			kind: "farm",
			id: farm.id,
			farmId: farm.id,
			userId: actor,
			isAdmin: true,
		});
		const events = (await loadAdminHistory(1)).events.filter(
			(row) => row.farm === farm.name,
		);
		expect(events.map((row) => [row.before, row.after])).toEqual([
			["management", null],
			[null, "management"],
			["supervisor", null],
			["management", "supervisor"],
			[null, "management"],
		]);
		expect(
			events.every(
				(row) =>
					row.actor === "Raka Mahendra" &&
					Number.isFinite(Date.parse(row.changedAt)),
			),
		).toBe(true);
		expect(
			(await loadState()).auditLogs.some((row) =>
				events.some((event) => event.id === row.id),
			),
		).toBe(false);
	});
	it("pages older changes without repeating the first page", async () => {
		const farm = await insertFarm({
			code: randomUUID().slice(0, 8),
			name: "Paging " + randomUUID(),
			commodity: "Alpukat",
		});
		for (let i = 0; i < 17; i++) {
			await saveFarmAssignment(
				{
					userId: target,
					farmId: farm.id,
					role: i % 2 ? "management" : "supervisor",
				},
				actor,
			);
		}
		const first = await loadAdminHistory(1);
		const second = await loadAdminHistory(2);
		expect(first.events).toHaveLength(15);
		expect(first.hasMore).toBe(true);
		expect(second.events.filter((row) => row.farm === farm.name)).toHaveLength(
			2,
		);
		expect(
			new Set([...first.events, ...second.events].map((row) => row.id)).size,
		).toBe(first.events.length + second.events.length);
	});
	it("records account status once for a repeated request, with both values", async () => {
		await setUserActiveStatus(target, false, actor);
		await setUserActiveStatus(target, false, actor);
		await setUserActiveStatus(target, true, actor);
		const entries = (await loadAdminHistory(1)).events.filter(
			(row) =>
				row.reason === "Status akun diubah" && row.target.includes("Sinta"),
		);
		expect(entries.slice(0, 2).map((row) => [row.before, row.after])).toEqual([
			[false, true],
			[true, false],
		]);
	});
});
