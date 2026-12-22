import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { createSeedState } from "#/db/seed-data";
import { buildRecapWorkbook } from "#/server/services/excel-export";
import { calculateFarmLoss } from "#/server/services/loss-report";

it("calculates batch percentages and reads both exported Excel reports", async () => {
	const state = createSeedState();
	const batch = { ...state.stockBatches[0], weightKg: 50, isClosed: true };
	const shipment = {
		...state.shipmentItems[0],
		stockBatchId: batch.id,
		sentKg: 50,
		receivedKg: 48,
	};
	const item = { ...state.saleItems[0], stockBatchId: batch.id, weightKg: 48 };
	const source = {
		...state,
		farmId: batch.farmId,
		month: "all",
		closedOnly: false,
		stockBatches: [batch],
		shipmentItems: [shipment],
		saleItems: [item],
	};
	const lossReport = calculateFarmLoss(source);
	expect(lossReport.batchRows[0]).toMatchObject({
		batchLossKg: 2,
		batchLossPercent: 4,
	});
	const open = calculateFarmLoss({
		...source,
		stockBatches: [{ ...batch, isClosed: false }],
		saleItems: [],
		shipmentItems: [{ ...shipment, sentKg: 20, receivedKg: null }],
	});
	expect(open.batchRows[0].batchLossPercent).toBe(0);
	const saleRows = [
		{
			invoiceNo: "INV-1",
			buyerName: "Pembeli",
			batches: "BCH-A, BCH-B",
			delivery: "SJ-1",
			shippedOn: "2026-12-10",
			soldOn: "2026-12-10",
			totalKg: 48,
			totalAmount: 100000,
			paidAmount: 40000,
			paymentStatusLabel: "Sebagian",
			fruitCount: 48,
			reviewed: true,
		},
	];
	for (const report of ["susut", "penjualan", "rekap"] as const) {
		const bytes = await buildRecapWorkbook({
			report,
			farmName: "Bukit Hijau",
			monthLabel: "Desember",
			treeRows: [],
			batchRows: [],
			saleRows,
			lossReport,
			paymentRows: [
				{
					invoiceNo: "INV-BULAN-LALU",
					paidOn: "2026-12-03",
					buyer: "Toko A",
					amount: 40000,
					method: "Transfer",
					recorder: "Petugas",
					reviewed: false,
					rejected: true,
				},
			],
			shipmentRows: [
				{
					note: "SJ-1",
					buyer: "Toko A",
					date: "2026-12-12",
					batch: "BCH-A",
					grade: "Grade B",
					sentFruit: 50,
					sentKg: 50,
					receivedFruit: null,
					receivedKg: null,
					status: "Menunggu penerimaan",
				},
			],
		});
		const book = new ExcelJS.Workbook();
		await book.xlsx.load(Uint8Array.from(bytes).buffer);
		expect(book.worksheets).toHaveLength(
			report === "susut" ? 5 : report === "penjualan" ? 2 : 11,
		);
		if (report === "rekap") {
			const delivery = book.getWorksheet("Distribusi per Grade")!;
			expect(delivery.getCell("E3").value).toBe("Grade B");
			expect(delivery.getCell("H3").value).toBeNull();
			expect(delivery.getCell("J3").value).toBe("Menunggu penerimaan");
		}
		if (report !== "penjualan") {
			const percent = book.getWorksheet("Susut per Batch")!.getCell("I3");
			expect(percent.value).toBe(0.04);
			expect(percent.numFmt).toBe("0.00%");
		}
		if (report !== "susut") {
			const sheet = book.getWorksheet("Penjualan & Pembayaran")!;
			expect(sheet.getCell("D4").value).toBe("BCH-A, BCH-B");
			expect(sheet.getCell("J4").value).toBe(60000);
			expect(sheet.getCell("H5").result).toBe(100000);
			const payments = book.getWorksheet("Pembayaran Masuk")!;
			expect(payments.getCell("A3").value).toEqual(
				new Date("2026-12-03T00:00:00Z"),
			);
			expect(payments.getCell("B3").value).toBe("INV-BULAN-LALU");
			expect(payments.getCell("G3").value).toBe("Ditolak");
			expect(payments.getCell("D4").result).toBe(40000);
		}
	}
});
