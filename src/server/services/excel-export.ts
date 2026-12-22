import ExcelJS from "exceljs";
import { formatAuditValues } from "#/lib/audit-values";
import { visibleRecapLossStages } from "#/lib/recap-loss-stages";
import type { LossReport } from "./loss-report";
import type { buildFarmRecap, buildRecapAudit, FieldReportRow } from "./recap";

export interface RecapBatchExportRow {
	batchCode: string;
	warehouseName: string;
	gradeName: string;
	harvestedOn: string;
	recordedOn: string;
	fruitCount: number;
	weightKg: number;
	sentKg: number;
	receivedKg: number;
	billedKg: number;
	balanceKg: number;
	reviewed: boolean;
	rejected?: boolean;
	isClosed: boolean;
}

export interface RecapSaleExportRow {
	invoiceNo: string;
	batches: string;
	delivery: string;
	shippedOn: string | null;
	buyerName: string;
	soldOn: string;
	totalKg: number;
	totalAmount: number;
	paidAmount: number;
	paymentStatusLabel: string;
	fruitCount: number | null;
	reviewed: boolean;
	rejected?: boolean;
}

interface ShipmentExportRow {
	note: string;
	buyer: string;
	date: string;
	batch: string;
	grade: string;
	sentFruit: number | null;
	sentKg: number;
	receivedFruit: number | null;
	receivedKg: number | null;
	status: string;
	quotedPrice?: number | null;
	finalPrice?: number | null;
	receivedAmount?: number | null;
}

interface PaymentExportRow {
	paidOn: string;
	invoiceNo: string;
	buyer: string;
	amount: number;
	method: string;
	recorder: string;
	reviewed: boolean;
	rejected?: boolean;
}

const XLS_DATE = "dd mmm yyyy";
const XLS_RUPIAH = '"Rp" #,##0.00';
const XLS_PERCENT = "0.00%";

function excelDate(value: string | null) {
	if (!value) return null;
	const date = new Date(value.slice(0, 10) + "T00:00:00Z");
	return Number.isFinite(date.getTime()) ? date : null;
}

function reviewLabel(reviewed: boolean, rejected?: boolean) {
	if (rejected) return "Ditolak";
	return reviewed ? "Selesai" : "Menunggu verifikasi";
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function safeCell(value: string): string {
	return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

export async function buildRecapWorkbook(params: {
	report?: "rekap" | "susut" | "penjualan";
	farmName: string;
	monthLabel: string;
	treeRows: FieldReportRow[];
	sourceFilters?: string;
	auditRows?: ReturnType<typeof buildRecapAudit>;
	shipmentRows?: ShipmentExportRow[];
	paymentRows?: PaymentExportRow[];
	recap?: Pick<
		ReturnType<typeof buildFarmRecap>,
		"summary" | "blockRows" | "fieldTotal"
	>;
	batchRows: RecapBatchExportRow[];
	saleRows: RecapSaleExportRow[];
	lossReport: LossReport;
}): Promise<Buffer> {
	const { fruitStages, weightStages } = visibleRecapLossStages(
		params.lossReport,
	);
	const workbook = new ExcelJS.Workbook();
	workbook.creator = "Sistem Pencatatan Kebun PSM";
	workbook.created = new Date();

	const headerFill: ExcelJS.Fill = {
		type: "pattern",
		pattern: "solid",
		fgColor: { argb: "FFE3EEDF" },
	};
	const headerFont: Partial<ExcelJS.Font> = {
		bold: true,
		color: { argb: "FF1B2A1F" },
	};

	const summary =
		params.recap && (!params.report || params.report === "rekap")
			? workbook.addWorksheet("Ringkasan")
			: undefined;
	if (summary && params.recap) {
		summary.addRow([
			`Ringkasan — ${params.farmName} · ${params.monthLabel}`,
		]).font = { bold: true, size: 14 };
		for (const group of params.recap.summary) {
			const heading = summary.addRow([group.label, group.period]);
			heading.eachCell((cell) => {
				cell.fill = headerFill;
				cell.font = headerFont;
			});
			for (const metric of group.metrics) {
				const row = summary.addRow([
					metric.label,
					metric.value,
					metric.unit === "kg" ? "kg" : metric.unit === "rupiah" ? "Rp" : "",
				]);
				row.getCell(2).numFmt = metric.unit === "kg" ? "#,##0.##" : "#,##0";
			}
			summary.addRow([]);
		}
		const blockHeader = summary.addRow([
			"Blok",
			"Pohon aktif",
			"Pohon aktif tercatat",
			"Catatan fase",
			"Pengukuran",
			"Buah dipetik",
			"Berat petik (kg)",
		]);
		blockHeader.eachCell((cell) => {
			cell.fill = headerFill;
			cell.font = headerFont;
		});
		for (const b of [...params.recap.blockRows, params.recap.fieldTotal]) {
			const row = summary.addRow([
				safeCell(b.name),
				b.activeTrees,
				b.recordedTrees,
				b.phases,
				b.measurements,
				b.harvestedFruit,
				b.harvestedKg,
			]);
			if (b.id === "all") row.font = headerFont;
		}
		summary.columns.forEach((col, index) => {
			col.width = index === 0 ? 38 : index === 1 ? 55 : 22;
		});
	}

	// Tree activity summary.
	const treeSheet = workbook.addWorksheet("Rekap Pohon");
	treeSheet.addRow([`Rekap Pohon — ${params.farmName} (${params.monthLabel})`]);
	treeSheet.getRow(1).font = { bold: true, size: 13 };
	treeSheet.getCell("A1").note = params.sourceFilters
		? "Filter laporan petugas · " + params.sourceFilters
		: "Seluruh catatan petugas pada periode pilihan.";
	treeSheet.addRow([
		"ID Pohon",
		"Blok",
		"Jenis Catatan",
		"Tanggal Kejadian",
		"Tanggal Input",
		"Rincian",
		"Pencatat",
		"Jumlah buah",
		"Berat (kg)",
		"Diameter (cm)",
		"Tinggi (m)",
		"Header",
		"Cabang",
	]);
	treeSheet.getRow(2).eachCell((cell) => {
		cell.fill = headerFill;
		cell.font = headerFont;
	});
	for (const r of params.treeRows) {
		treeSheet.addRow([
			safeCell(r.treeCode),
			safeCell(r.blockName),
			safeCell(r.label),
			excelDate(r.occurredOn),
			excelDate(r.recordedAt),
			safeCell(r.details.join(" · ")),
			safeCell(r.recorderName),
			r.fruitCount,
			r.weightKg,
			r.measurements?.diameterCm ?? null,
			r.measurements?.heightM ?? null,
			r.measurements?.mainBranchCount ?? null,
			r.measurements?.branchCount ?? null,
		]);
	}
	treeSheet.columns.forEach((col) => {
		col.width = 20;
	});

	treeSheet.getColumn(4).numFmt = treeSheet.getColumn(5).numFmt = XLS_DATE;
	treeSheet.getColumn(6).width = 58;
	treeSheet.getColumn(6).alignment = { wrapText: true, vertical: "top" };

	// Group stock by recording date and shipments by shipment date on a separate sheet.
	const stockSheet = workbook.addWorksheet("Stok & Distribusi");
	stockSheet.addRow([
		`Stok & Distribusi — ${params.farmName} · ${params.monthLabel}`,
	]);
	stockSheet.getRow(1).font = { bold: true, size: 13 };
	stockSheet.addRow([
		"Kode Batch",
		"Gudang",
		"Grade",
		"Tanggal Petik",
		"Tanggal Catat",
		"Jumlah Buah",
		"Stok (kg)",
		"Dikirim (kg)",
		"Diterima (kg)",
		"Berat pada faktur (kg)",
		"Status Batch",
		"Saldo gudang (kg)",
		"Verifikasi stok",
	]);
	stockSheet.getRow(2).eachCell((cell) => {
		cell.fill = headerFill;
		cell.font = headerFont;
	});
	for (const b of params.batchRows) {
		stockSheet.addRow([
			safeCell(b.batchCode),
			safeCell(b.warehouseName),
			safeCell(b.gradeName),
			excelDate(b.harvestedOn),
			excelDate(b.recordedOn),
			b.fruitCount,
			b.weightKg,
			b.sentKg,
			b.receivedKg,
			b.billedKg,
			b.isClosed ? "Selesai" : "Berjalan",
			b.balanceKg,
			reviewLabel(b.reviewed, b.rejected),
		]);
	}
	stockSheet.columns.forEach((col) => {
		col.width = 18;
	});

	stockSheet.getColumn(4).numFmt = stockSheet.getColumn(5).numFmt = XLS_DATE;

	const delivery = workbook.addWorksheet("Distribusi per Grade");
	delivery.addRow([
		"Distribusi per grade · " + params.farmName + " · " + params.monthLabel,
	]);
	delivery.addRow([
		"Surat jalan",
		"Toko",
		"Tanggal kirim",
		"Batch",
		"Grade",
		"Buah dikirim",
		"Berat kirim (kg)",
		"Buah diterima",
		"Berat diterima (kg)",
		"Status surat jalan",
		"Harga surat jalan (Rp/kg)",
		"Harga akhir (Rp/kg)",
		"Nilai penerimaan (Rp)",
	]);
	delivery.getColumn(3).numFmt = XLS_DATE;
	for (const row of params.shipmentRows ?? []) {
		delivery.addRow([
			safeCell(row.note),
			safeCell(row.buyer),
			excelDate(row.date),
			safeCell(row.batch),
			safeCell(row.grade),
			row.sentFruit,
			row.sentKg,
			row.receivedFruit,
			row.receivedKg,
			row.status,
			row.quotedPrice ?? null,
			row.finalPrice ?? null,
			row.receivedAmount ?? null,
		]);
	}
	for (const column of delivery.columns) column.width = 23;
	for (const index of [11, 12, 13])
		delivery.getColumn(index).numFmt = XLS_RUPIAH;

	// Group invoices by invoice date.
	const salesSheet = workbook.addWorksheet("Penjualan & Pembayaran");
	salesSheet.addRow([`Penjualan & Pembayaran — ${params.farmName}`]);
	salesSheet.getRow(1).font = { bold: true, size: 13 };
	salesSheet.addRow([
		"Transaksi",
		null,
		null,
		"Distribusi",
		null,
		null,
		"Tagihan dan pembayaran",
	]);
	salesSheet.mergeCells("A2:C2");
	salesSheet.mergeCells("D2:F2");
	salesSheet.mergeCells("G2:M2");
	salesSheet.addRow([
		"No. Faktur",
		"Pembeli",
		"Tanggal faktur",
		"Kode Batch",
		"Surat Jalan",
		"Tanggal Kirim",
		"Berat pada faktur (kg)",
		"Nilai faktur (Rp)",
		"Total Terbayar (Rp)",
		"Sisa Tagihan (Rp)",
		"Status Pembayaran",
		"Buah pada faktur",
		"Verifikasi tagihan",
	]);
	salesSheet.getRow(2).eachCell((cell) => {
		cell.fill = headerFill;
		cell.font = headerFont;
	});
	for (const s of params.saleRows) {
		salesSheet.addRow([
			safeCell(s.invoiceNo),
			safeCell(s.buyerName),
			excelDate(s.soldOn),
			safeCell(s.batches),
			safeCell(s.delivery),
			excelDate(s.shippedOn),
			s.totalKg,
			s.totalAmount,
			s.paidAmount,
			s.totalAmount - s.paidAmount,
			safeCell(s.paymentStatusLabel),
			s.fruitCount,
			reviewLabel(s.reviewed, s.rejected),
		]);
	}
	salesSheet.columns.forEach((col) => {
		col.width = 22;
	});

	const payments = workbook.addWorksheet("Pembayaran Masuk");
	payments.addRow([
		"Pembayaran masuk · " + params.farmName + " · " + params.monthLabel,
	]);
	payments.addRow([
		"Tanggal bayar",
		"Nomor faktur",
		"Toko",
		"Nominal (Rp)",
		"Metode",
		"Pencatat",
		"Verifikasi",
	]);
	payments.getColumn(1).numFmt = XLS_DATE;
	payments.getColumn(4).numFmt = XLS_RUPIAH;
	for (const row of params.paymentRows ?? []) {
		payments.addRow([
			excelDate(row.paidOn),
			safeCell(row.invoiceNo),
			safeCell(row.buyer),
			row.amount,
			safeCell(row.method),
			safeCell(row.recorder),
			reviewLabel(row.reviewed, row.rejected),
		]);
	}
	for (const column of payments.columns) column.width = 24;

	// Report weight loss and fruit loss by stage.
	const lossSheet = workbook.addWorksheet("Rekap Susut");
	lossSheet.addRow([`Rekap Susut — ${params.farmName} (${params.monthLabel})`]);
	lossSheet.getRow(1).font = { bold: true, size: 13 };
	lossSheet.addRow([
		"Tahap",
		"Rumus (kg)",
		"Berat Masuk (kg)",
		"Berat Keluar (kg)",
		"Susut (kg)",
		"Persentase Susut (%)",
	]);
	lossSheet.getRow(2).eachCell((cell) => {
		cell.fill = headerFill;
		cell.font = headerFont;
	});
	for (const st of weightStages) {
		lossSheet.addRow([
			st.label,
			st.calculationNote,
			st.inputWeightKg,
			st.outputWeightKg,
			st.lossKg,
			st.percent / 100,
		]);
	}
	lossSheet.getColumn(6).numFmt = XLS_PERCENT;
	lossSheet.addRow([]);
	lossSheet
		.addRow(["Tahap (buah)", "Buah awal", "Buah susut", "Persentase"])
		.eachCell((cell) => {
			cell.font = headerFont;
			cell.fill = headerFill;
		});
	for (const st of fruitStages) {
		const row = lossSheet.addRow([
			st.label,
			st.base,
			st.lost,
			st.percent == null ? null : st.percent / 100,
		]);
		row.getCell(4).numFmt = XLS_PERCENT;
	}
	lossSheet.addRow(["Buah diterima toko", params.lossReport.receivedFruit]);
	lossSheet.columns.forEach((col) => {
		col.width = 24;
	});

	const detail = workbook.addWorksheet("Susut per Batch");
	const selection = params.lossReport.closedOnly
		? "Batch selesai"
		: "Semua batch";
	detail.addRow([
		`Susut per Batch — ${params.farmName} · ${params.monthLabel} · ${selection}`,
	]);
	detail.addRow([
		"Kode Batch",
		"Tanggal Petik",
		"Status",
		"Stok (kg)",
		"Kirim (kg)",
		"Diterima (kg)",
		"Susut simpan (kg)",
		"Susut tercatat (kg)",
		"Susut berat (%)",
		"Buah awal",
		"Buah susut",
		"Susut kirim (kg)",
		"Kiriman belum diterima",
		"Kiriman asal",
	]);
	const batchSources = new Map<
		string,
		NonNullable<LossReport["batchRows"][number]["sourceDispatch"]>
	>();
	for (const b of params.lossReport.batchRows) {
		detail.addRow([
			safeCell(b.batchCode),
			new Date(`${b.harvestedOn}T00:00:00Z`),
			b.isClosed ? "Selesai" : "Berjalan",
			b.initialStockKg,
			b.sentKg,
			b.receivedKg,
			b.warehouseLossKg,
			b.batchLossKg,
			b.batchLossPercent === null ? null : b.batchLossPercent / 100,
			b.batchFruits.start,
			b.batchFruits.lost,
			b.deliveryLossKg,
			b.pendingReceipts,
			b.sourceDispatch ? safeCell(b.sourceDispatch.code) : null,
		]);
		if (b.sourceDispatch)
			batchSources.set(b.sourceDispatch.id, b.sourceDispatch);
	}
	if (batchSources.size) {
		detail.addRow([]);
		detail.addRow(["Susut pentil per kiriman asal (buah)"]);
		detail
			.addRow([
				"Kiriman asal",
				"Pentil sebelum sortasi",
				"Pentil setelah sortasi",
				"Susut sortasi (buah)",
				"Susut sortasi (%)",
				"Buah dipetik",
				"Susut ke petik (buah)",
				"Susut ke petik (%)",
			])
			.eachCell((cell) => {
				cell.fill = headerFill;
				cell.font = headerFont;
			});
		for (const source of batchSources.values()) {
			const row = detail.addRow([
				safeCell(source.code),
				source.sort.start,
				source.picking.start,
				source.sort.lost,
				source.sort.percent == null ? null : source.sort.percent / 100,
				source.picking.end,
				source.picking.lost,
				source.picking.percent == null ? null : source.picking.percent / 100,
			]);
			row.getCell(5).numFmt = row.getCell(8).numFmt = XLS_PERCENT;
		}
	}
	detail.getCell("G2").note =
		"Mencakup selisih positif antara saldo gudang dan berat hasil timbang ulang.";
	detail.getCell("I2").note =
		"Pembagi: berat stok awal setelah grading. Susut pengiriman dihitung saat penerimaan dicatat.";
	detail.getColumn(9).numFmt = lossSheet.getColumn(6).numFmt = XLS_PERCENT;
	detail.getColumn(2).numFmt =
		salesSheet.getColumn(3).numFmt =
		salesSheet.getColumn(6).numFmt =
			XLS_DATE;
	for (const col of [8, 9, 10]) salesSheet.getColumn(col).numFmt = XLS_RUPIAH;
	salesSheet.getCell("A1").value =
		`Penjualan & Pembayaran — ${params.farmName} · ${params.monthLabel} (tanggal faktur)`;
	lossSheet.getCell("A1").value =
		`Rekap Susut — ${params.farmName} · ${params.monthLabel} · ${selection}`;
	lossSheet.getColumn(2).width = 65;
	detail.columns.forEach((col) => {
		col.width = 20;
	});
	salesSheet.getColumn(4).width = 38;
	salesSheet.getColumn(4).alignment = { wrapText: true };
	const treeLoss = workbook.addWorksheet("Susut per Pohon");
	treeLoss.addRow(["Susut pentil ke petik"]);
	treeLoss.addRow([
		"Kode pohon",
		"Siklus lengkap",
		"Buah dipetik",
		"Pentil dihitung",
		"Susut buah",
		"Susut (%)",
	]);
	treeLoss.getColumn(6).numFmt = XLS_PERCENT;
	for (const row of params.lossReport.treeRows) {
		treeLoss.addRow([
			safeCell(row.code),
			row.closedCycles,
			row.picked,
			row.fruits.start,
			row.fruits.lost,
			row.fruits.percent == null ? null : row.fruits.percent / 100,
		]);
	}
	const farmLoss = workbook.addWorksheet("Susut Kebun ke Gudang");
	farmLoss.addRow(["Susut perjalanan dan sortir"]);
	farmLoss.addRow([
		"Kode kiriman",
		"Tanggal petik",
		"Buah dikirim",
		"Buah tiba",
		"Susut buah perjalanan",
		"Susut buah sortir",
		"Kg dikirim",
		"Kg tiba",
		"Susut kg perjalanan",
		"Susut kg sortir",
		"Susut berat (%)",
	]);
	farmLoss.getColumn(11).numFmt = XLS_PERCENT;
	farmLoss.getColumn(2).numFmt = XLS_DATE;
	for (const row of params.lossReport.intakeRows) {
		farmLoss.addRow([
			safeCell(row.code),
			excelDate(row.date),
			row.fruits.start,
			row.fruits.end,
			row.fruits.lost,
			row.sortFruit,
			row.weight.start,
			row.weight.end,
			row.weight.lost,
			row.sortKg,
			row.weight.percent == null ? null : row.weight.percent / 100,
		]);
	}
	const deliveryLoss = workbook.addWorksheet("Susut Gudang ke Toko");
	deliveryLoss.addRow(["Susut per surat jalan"]);
	deliveryLoss.addRow([
		"Surat jalan",
		"Toko",
		"Tanggal kirim",
		"Penerimaan",
		"Buah dikirim",
		"Buah diterima",
		"Susut buah",
		"Kg dikirim",
		"Kg diterima",
		"Susut kg",
		"Susut berat (%)",
	]);
	deliveryLoss.getColumn(11).numFmt = XLS_PERCENT;
	deliveryLoss.getColumn(3).numFmt = XLS_DATE;
	for (const row of params.lossReport.deliveryRows) {
		deliveryLoss.addRow([
			safeCell(row.code),
			safeCell(row.buyer),
			excelDate(row.date),
			row.pending ? "Belum lengkap" : "Lengkap",
			row.fruits.start,
			row.fruits.end,
			row.fruits.lost,
			row.weight.start,
			row.weight.end,
			row.weight.lost,
			row.weight.percent == null ? null : row.weight.percent / 100,
		]);
	}
	for (const sheet of [treeLoss, farmLoss, deliveryLoss])
		for (const column of sheet.columns) column.width = 24;
	const audit = workbook.addWorksheet("Jejak Perubahan");
	audit.addRow([
		"Jejak perubahan · " + params.farmName + " · " + params.monthLabel,
	]);
	audit.addRow([
		"Tanggal koreksi",
		"Jenis catatan",
		"ID catatan",
		"Dikoreksi oleh",
		"Nilai lama",
		"Nilai baru",
		"Alasan koreksi",
	]);
	audit.getColumn(1).numFmt = XLS_DATE;
	for (const row of params.auditRows ?? []) {
		audit.addRow([
			excelDate(row.changedAt),
			safeCell(row.tableLabel),
			safeCell(row.recordId),
			safeCell(row.userName),
			safeCell(formatAuditValues(row.oldValues)),
			safeCell(formatAuditValues(row.newValues)),
			safeCell(row.reason),
		]);
	}
	for (const [index, width] of [20, 24, 40, 25, 38, 38, 46].entries()) {
		audit.getColumn(index + 1).width = width;
		audit.getColumn(index + 1).alignment = { wrapText: true, vertical: "top" };
	}
	for (const sheet of workbook.worksheets) {
		const last = sheet.columnCount;
		const header = sheet === salesSheet ? 3 : 2;
		sheet.mergeCells(1, 1, 1, last);
		sheet.getRow(1).height = 30;
		sheet.getCell("A1").fill = {
			type: "pattern",
			pattern: "solid",
			fgColor: { argb: "FF245638" },
		};
		sheet.getCell("A1").font = {
			bold: true,
			size: 14,
			color: { argb: "FFFFFFFF" },
		};
		if (sheet === summary) {
			sheet.views = [{ state: "frozen", ySplit: 1 }];
			continue;
		}
		sheet.getRow(header).eachCell((cell) => {
			cell.font = headerFont;
			cell.fill = headerFill;
		});
		sheet.getRow(header).height = 24;
		sheet.views = [{ state: "frozen", ySplit: header }];
		if (sheet !== lossSheet)
			sheet.autoFilter = {
				from: { row: header, column: 1 },
				to: { row: sheet.rowCount, column: last },
			};
		sheet.pageSetup = {
			orientation: "landscape",
			fitToPage: true,
			fitToWidth: 1,
			fitToHeight: 0,
			printTitlesRow: `1:${header}`,
		};
	}
	if (params.saleRows.length) {
		const end = salesSheet.rowCount;
		const total = salesSheet.addRow(["Total"]);
		for (const col of ["G", "H", "I", "J"])
			total.getCell(col).value = {
				formula: `SUBTOTAL(109,${col}4:${col}${end})`,
				result: params.saleRows.reduce(
					(sum, r) =>
						sum +
						(col === "G"
							? r.totalKg
							: col === "H"
								? r.totalAmount
								: col === "I"
									? r.paidAmount
									: r.totalAmount - r.paidAmount),
					0,
				),
			};
		total.font = headerFont;
	}
	if (params.report === "susut") {
		for (const sheet of [
			treeSheet,
			stockSheet,
			salesSheet,
			delivery,
			payments,
			audit,
		])
			workbook.removeWorksheet(sheet.id);
	} else if (params.report === "penjualan") {
		for (const sheet of [
			treeSheet,
			stockSheet,
			lossSheet,
			detail,
			treeLoss,
			farmLoss,
			deliveryLoss,
			delivery,
			audit,
		])
			workbook.removeWorksheet(sheet.id);
	}
	if (params.report !== "susut" && params.paymentRows?.length) {
		const sumRow = payments.addRow(["Total masuk"]);
		sumRow.font = headerFont;
		sumRow.getCell(4).value = {
			formula: "SUBTOTAL(109,D3:D" + (sumRow.number - 1) + ")",
			result: params.paymentRows.reduce((sum, row) => sum + row.amount, 0),
		};
	}
	const arrayBuffer = await workbook.xlsx.writeBuffer();
	return Buffer.from(arrayBuffer);
}
