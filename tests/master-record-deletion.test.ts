import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "#/db";
import {
	deleteMasterRecordSchema,
	type MasterRecordKind,
} from "#/lib/validation/schemas";
import {
	createHarvestDispatch,
	deleteMasterRecord,
	insertBlock,
	insertBuyer,
	insertFarm,
	insertGrade,
	insertPhaseRecord,
	insertTreesBulk,
	insertWarehouse,
	loadState,
	receiveHarvestDispatch,
	saveFarmAssignment,
	scopeTransactions,
} from "#/server/services/store";

const backends = [{ name: "local JSON", url: "" }];
if (process.env.PSM_TEST_DATABASE_URL)
	backends.push({ name: "PostgreSQL", url: process.env.PSM_TEST_DATABASE_URL });

describe.each(backends)("Master record deletion ($name)", ({ url }) => {
	let localFile: string;
	const userId = "demo-supervisor";

	beforeEach(() => {
		localFile = join(tmpdir(), `psm-delete-test-${randomUUID()}.json`);
		vi.stubEnv("DATABASE_URL", url);
		vi.stubEnv("PSM_ENV", "local");
		vi.stubEnv("PSM_LOCAL_STORE_PATH", localFile);
	});

	afterEach(async () => {
		await closeDb();
		vi.unstubAllEnvs();
		await rm(localFile, { force: true });
	});

	async function arjasariId() {
		const farm = (await loadState()).farms.find((row) => row.code === "ARJ");
		assert.ok(farm);
		return farm.id;
	}

	function remove(kind: MasterRecordKind, id: string, farmId: string) {
		return deleteMasterRecord({
			...deleteMasterRecordSchema.parse({ kind, id }),
			farmId,
			userId,
		});
	}

	it("deletes unused records and preserves their parent and child boundaries", async () => {
		const suffix = randomUUID().slice(0, 8);
		const activeFarmId = await arjasariId();
		const farm = await insertFarm({
			code: `U-${suffix}`,
			name: "Kebun uji",
			commodity: "alpukat",
		});
		await saveFarmAssignment({ userId, farmId: farm.id, role: "supervisor" }, userId);
		const block = await insertBlock({
			farmId: farm.id,
			code: "BA",
			name: "Blok A",
		});
		const [tree] = await insertTreesBulk({
			blockId: block.id,
			prefix: `U-${suffix}`,
			startNumber: 1,
			endNumber: 1,
		});
		const warehouse = await insertWarehouse({
			code: `G-${suffix}`,
			name: "Gudang uji",
		});
		const grade = await insertGrade({
			commodity: "alpukat",
			code: "U",
			name: "Grade uji",
		});
		const buyer = await insertBuyer({ name: "Pembeli uji", type: "ritel" });

		await expect(remove("tree", tree.id, activeFarmId)).rejects.toThrow(
			"kebun aktif",
		);
		await expect(remove("block", block.id, farm.id)).rejects.toThrow(
			"masih memiliki pohon",
		);
		await expect(remove("farm", farm.id, farm.id)).rejects.toThrow(
			"masih memiliki blok",
		);
		await expect(
			deleteMasterRecord({
				kind: "buyer",
				id: buyer.id,
				farmId: activeFarmId,
				userId: "demo-field",
			}),
		).rejects.toThrow("Hanya admin atau supervisor");
		await remove("tree", tree.id, farm.id);
		await remove("block", block.id, farm.id);
		await remove("warehouse", warehouse.id, farm.id);
		await remove("grade", grade.id, farm.id);
		await remove("buyer", buyer.id, farm.id);
		await remove("farm", farm.id, farm.id);

		const state = await loadState();
		expect(state.farms.some((row) => row.id === activeFarmId)).toBe(true);
		for (const [rows, id] of [
			[state.farms, farm.id],
			[state.blocks, block.id],
			[state.trees, tree.id],
			[state.warehouses, warehouse.id],
			[state.grades, grade.id],
			[state.buyers, buyer.id],
		] as const)
			expect(rows.some((row) => row.id === id)).toBe(false);
		expect(state.farmAssignments.some((row) => row.farmId === farm.id)).toBe(
			false,
		);
	});

	it("preserves referenced masters, including a receipt with no graded stock", async () => {
		const farmId = await arjasariId();
		const before = await loadState();
		const stock = before.stockBatches.find((row) => row.farmId === farmId);
		const [sale] = scopeTransactions(before, farmId).sales;
		const block = before.blocks.find((row) => row.farmId === farmId);
		assert.ok(stock && sale && block);
		const suffix = randomUUID().slice(0, 8);
		const [tree] = await insertTreesBulk({
			blockId: block.id,
			prefix: `R-${suffix}`,
			startNumber: 1,
			endNumber: 1,
		});
		const phase = await insertPhaseRecord({
			treeId: tree.id,
			phase: "harvest",
			occurredOn: "2027-04-15",
			fruitCount: 10,
			weightKg: 10,
			recordedBy: userId,
		});
		const dispatch = await createHarvestDispatch({
			farmId,
			phaseIds: [phase.id],
			recordedBy: userId,
		});
		const warehouse = await insertWarehouse({
			code: `R-${suffix}`,
			name: "Penerimaan tanpa stok",
		});
		await receiveHarvestDispatch({
			lotId: dispatch.id,
			farmIds: new Set([farmId]),
			warehouseId: warehouse.id,
			fruitCount: 10,
			weightKg: 10,
			grades: [],
			recordedBy: userId,
		});

		await expect(remove("farm", farmId, farmId)).rejects.toThrow("transaksi");
		await expect(remove("tree", tree.id, farmId)).rejects.toThrow(
			"catatan fase atau pengukuran",
		);
		await expect(
			remove("warehouse", stock.warehouseId, farmId),
		).rejects.toThrow("penerimaan atau stok");
		await expect(remove("warehouse", warehouse.id, farmId)).rejects.toThrow(
			"penerimaan atau stok",
		);
		await expect(remove("grade", stock.gradeId, farmId)).rejects.toThrow(
			"stok",
		);
		await expect(remove("buyer", sale.buyerId, farmId)).rejects.toThrow(
			"distribusi atau tagihan",
		);
		const after = await loadState();
		expect(after.phaseRecords.some((row) => row.id === phase.id)).toBe(true);
		expect(
			after.harvestDispatches?.find((row) => row.id === dispatch.id)?.receipt
				?.warehouseId,
		).toBe(warehouse.id);
		expect(after.stockBatches.some((row) => row.id === stock.id)).toBe(true);
		expect(after.sales.some((row) => row.id === sale.id)).toBe(true);
	});

	it("serializes tree deletion against a new phase entry", async () => {
		const farmId = await arjasariId();
		const block = (await loadState()).blocks.find(
			(row) => row.farmId === farmId,
		);
		assert.ok(block);
		const [tree] = await insertTreesBulk({
			blockId: block.id,
			prefix: `C-${randomUUID().slice(0, 8)}`,
			startNumber: 1,
			endNumber: 1,
		});
		const [deletion, entry] = await Promise.allSettled([
			remove("tree", tree.id, farmId),
			insertPhaseRecord({
				treeId: tree.id,
				phase: "flowering",
				occurredOn: "2027-04-15",
				recordedBy: userId,
			}),
		]);
		expect(entry.status).not.toBe(deletion.status);
		const state = await loadState();
		expect(state.trees.some((row) => row.id === tree.id)).toBe(
			entry.status === "fulfilled",
		);
		expect(state.phaseRecords.some((row) => row.treeId === tree.id)).toBe(
			entry.status === "fulfilled",
		);
	});
});
