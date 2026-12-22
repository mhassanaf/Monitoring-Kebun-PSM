import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "#/db";
import { auditLog } from "#/db/schema";
import { auditFilters } from "#/lib/admin-audit";
import { findAuditEvent, listAuditLog } from "#/server/services/admin-audit";
import {
	deleteMasterRecord,
	insertBuyer,
	loadState,
	setUserActiveStatus,
} from "#/server/services/store";

const testDatabase = process.env.PSM_TEST_DATABASE_URL;
const actor = "demo-supervisor";

describe.skipIf(!testDatabase)("Admin Audit Log (PostgreSQL)", () => {
	beforeAll(() => vi.stubEnv("DATABASE_URL", testDatabase!));
	afterAll(async () => { await closeDb(); vi.unstubAllEnvs(); });

	it("keeps searchable master data history after deletion", async () => {
		const name = "Audit buyer " + crypto.randomUUID().slice(0, 8);
		const buyer = await insertBuyer({ name, type: "ritel" }, actor);
		const farmId = (await loadState()).farms[0].id;
		await deleteMasterRecord({ kind: "buyer", id: buyer.id, farmId, userId: actor, isAdmin: true });
		const directory = await listAuditLog(auditFilters.parse({ q: name, entity: "buyer", actor }));
		expect(directory.total).toBe(2);
		expect(directory.items.map(row => [row.action, row.target])).toEqual([["delete", name], ["insert", name]]);
		const onlyDelete = await listAuditLog(auditFilters.parse({ q: name, action: "delete" }));
		expect(onlyDelete.items.map(row => row.id)).toEqual([directory.items[0].id]);
		const detail = await findAuditEvent(directory.items[0].id, 1);
		expect(detail?.entry).toMatchObject({ actorId: actor, oldValues: { name, id: buyer.id }, newValues: {} });
		expect(detail?.trail.map(row => row.action)).toEqual(["delete", "insert"]);
		expect(await findAuditEvent(crypto.randomUUID(), 1)).toBeNull();
	});

	it("filters semantically and groups changes to account status across different record IDs", async () => {
		await setUserActiveStatus("demo-admin", false, actor);
		await setUserActiveStatus("demo-admin", true, actor);
		const page = await listAuditLog(auditFilters.parse({ q: "Status akun diubah", entity: "admin_access", action: "update", actor }));
		const rows = page.items.filter(row => row.target === "Sinta Lestari");
		expect(rows.length).toBeGreaterThanOrEqual(2);
		expect(rows[0].recordId).not.toBe(rows[1].recordId);
		const detail = await findAuditEvent(rows[0].id, 1);
		expect(detail?.entry.newValues.value).toBe(true);
		expect(detail?.trail.map(row => row.id)).toContain(rows[1].id);
	});

	it("combines action, search and WIB date filters with stable page ordering", async () => {
		const prefix = "audit filter fixture " + crypto.randomUUID().slice(0, 8);
		const equalTime = new Date("2026-06-08T17:00:00.000Z");
		const ids = Array.from({length: 21}, () => crypto.randomUUID());
		await getDb()!.insert(auditLog).values([
			...ids.map(id => ({
				id, userId: actor, tableName: "shipment", recordId: crypto.randomUUID(),
				changedAt: equalTime, reason: prefix + " %_", oldValues: {}, newValues: { reviewStatus: "verified" },
			})),
			{ userId: actor, tableName: "shipment", recordId: crypto.randomUUID(),
				changedAt: new Date("2026-06-08T16:59:59.999Z"), reason: prefix + " %_", oldValues: {}, newValues: { reviewStatus: "verified" } },
			{ userId: actor, tableName: "shipment", recordId: crypto.randomUUID(),
				changedAt: new Date("2026-06-09T17:00:00.000Z"), reason: prefix + " %_", oldValues: {}, newValues: { reviewStatus: "verified" } },
			{ userId: actor, tableName: "shipment", recordId: crypto.randomUUID(),
				changedAt: equalTime, reason: prefix + " abc", oldValues: {}, newValues: { reviewStatus: "verified" } },
		]);
		const filters = auditFilters.parse({
			q: prefix + " %_", actor, entity: "shipment", action: "verify", from: "2026-06-09", to: "2026-06-09",
		});
		const first = await listAuditLog(filters);
		const second = await listAuditLog({ ...filters, page: 2 });
		expect(first.total).toBe(21);
		expect(first.items).toHaveLength(20);
		expect(second.items).toHaveLength(1);
		expect([...first.items, ...second.items].map(row => row.id)).toEqual(ids.sort().reverse());
	});
});
