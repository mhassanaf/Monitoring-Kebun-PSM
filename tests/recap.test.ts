import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { createSeedState } from "#/db/seed-data";
import { buildRecapWorkbook } from "#/server/services/excel-export";
import { calculateFarmLoss } from "#/server/services/loss-report";
import { buildFarmRecap, buildRecapAudit } from "#/server/services/recap";
import { scopeTransactions } from "#/server/services/store";

it("includes unverified farm activities and uses the date of each transaction", () => {
	const seed = createSeedState();
	const farmId = seed.farms[0].id;
	const state = scopeTransactions(seed, farmId);
	const sale = state.sales[0];
	const measurement = state.treeMeasurements.find((row) =>
		state.trees.some(
			(tree) =>
				tree.id === row.treeId &&
				state.blocks.some(
					(block) => block.id === tree.blockId && block.farmId === farmId,
				),
		),
	)!;
	const filters = {
		month: "2026-12",
		blockId: "all",
		phase: "all",
		recorderId: "all",
		treeQuery: "",
	};

	const recap = buildFarmRecap(
		{
			...state,
			treeMeasurements: [{ ...measurement, occurredOn: "2026-12-04" }],
			sales: [{ ...sale, soldOn: "2026-11-30", totalAmount: 100_000 }],
			payments: [
				{
					...state.payments[0],
					saleId: sale.id,
					paidOn: "2026-12-01",
					amount: 40_000,
				},
			],
			recordReviews: [],
		},
		farmId,
		filters,
	);
	expect(recap.rows).toMatchObject([
		{
			id: measurement.id,
			kind: "measurement",
			recordedBy: measurement.recordedBy,
		},
	]);
	expect(recap.fieldTotal.measurements).toBe(1);
	expect(
		recap.blockRows.reduce((total, block) => total + block.measurements, 0),
	).toBe(1);
	expect(recap.availableMonths).toContain("2026-12");
	expect(
		recap.summary.find((group) => group.label === "Tagihan dan pembayaran")
			?.metrics,
	).toEqual(
		expect.arrayContaining([
			{ label: "Faktur", value: 0 },
			{ label: "Pembayaran masuk", value: 40_000, unit: "rupiah" },
		]),
	);

	const filtered = buildFarmRecap(state, farmId, {
		...filters,
		month: "all",
		phase: "measurement",
		recorderId: measurement.recordedBy,
		treeQuery: state.trees.find((tree) => tree.id === measurement.treeId)!.code,
	});
	expect(filtered.rows.length).toBeGreaterThan(0);
	expect(
		filtered.rows.every(
			(row) =>
				row.kind === "measurement" &&
				row.recordedBy === measurement.recordedBy &&
				row.treeId === measurement.treeId,
		),
	).toBe(true);
	expect(filtered.fieldTotal.phases).toBeGreaterThan(0);
});

it("exports summary figures as numeric Excel cells and includes the recorder", async () => {
	const seed = createSeedState();
	const farm = seed.farms[0];
	const state = scopeTransactions(seed, farm.id);
	const recap = buildFarmRecap(state, farm.id, {
		month: "all",
		blockId: "all",
		phase: "measurement",
		recorderId: "all",
		treeQuery: "",
	});
	const source = recap.rows[0];
	const bytes = await buildRecapWorkbook({
		report: "rekap",
		farmName: farm.name,
		monthLabel: "Semua periode",
		recap,
		treeRows: [source],
		auditRows: buildRecapAudit(
			{
				...state,
				auditLogs: [
					{
						id: "export-audit",
						userId: source.recordedBy,
						tableName: "tree_measurement",
						recordId: source.id,
						oldValues: { heightM: 2 },
						newValues: { heightM: 2.1 },
						reason: "Koreksi tinggi",
						changedAt: "2026-12-04T11:00:00Z",
					},
				],
			},
			farm.id,
			"2026-12",
		),
		batchRows: [],
		saleRows: [],
		lossReport: calculateFarmLoss({
			...state,
			farmId: farm.id,
			month: "all",
			closedOnly: false,
		}),
	});
	const book = new ExcelJS.Workbook();
	await book.xlsx.load(Uint8Array.from(bytes).buffer);
	const summary = book.getWorksheet("Ringkasan")!;
	expect(summary.getCell("A1").value).toContain("Semua periode");
	expect(summary.getCell("A3").value).toBe("Blok");
	expect(summary.getCell("B3").value).toBe(recap.blocks.length);
	const trees = book.getWorksheet("Rekap Pohon")!;
	expect(trees.getCell("G3").value).toBe(source.recorderName);
	expect(trees.getCell("D3").value).toBeInstanceOf(Date);
	expect(trees.getCell("J3").value).toBe(source.measurements?.diameterCm);
	const history = book.getWorksheet("Jejak Perubahan")!;
	expect(history.getCell("A3").value).toEqual(new Date("2026-12-04T00:00:00Z"));
	expect(history.getCell("E3").value).toBe("heightM: 2");
	expect(history.getCell("G3").value).toBe("Koreksi tinggi");
});
