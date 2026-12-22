import { createFileRoute } from "@tanstack/react-router";
import { json } from "@tanstack/react-start";
import {
	canViewRecap,
	formatIndonesianMonth,
	PAYMENT_METHOD_LABELS,
	PAYMENT_STATUS_LABELS,
	PHASE_LABELS,
} from "#/lib/glossary";
import { calculateLineAmount, getReceivedPrice } from "#/lib/shipment-pricing";
import { getSessionContext } from "#/server/services/auth-session";
import {
	hasCompleteReceipt,
	repeatedShipmentLabels,
} from "#/server/services/distribution";
import { buildRecapWorkbook } from "#/server/services/excel-export";
import {
	buildFarmRecap,
	buildRecapAudit,
	buildRecapLoss,
	matchesReportMonth,
} from "#/server/services/recap";
import {
	computeBatchMetrics,
	loadFarmTransactions,
} from "#/server/services/store";
import { indexRecordReviews } from "#/server/services/verification";

export const Route = createFileRoute("/api/ekspor")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const ctx = await getSessionContext();
				if (
					!ctx ||
					!ctx.activeFarm ||
					!canViewRecap(ctx.activeRole ?? "field_officer")
				) {
					return json({ error: "Akses ditolak." }, { status: 403 });
				}

				const url = new URL(request.url);
				const kind = url.searchParams.get("report");
				const report =
					kind === "susut" || kind === "penjualan" ? kind : "rekap";
				const blockId = url.searchParams.get("blockId") || "all";
				const phase = url.searchParams.get("phase") || "all";
				const rawMonth = url.searchParams.get("month") || "all";
				const month =
					rawMonth === "all" || /^\d{4}-\d{2}$/.test(rawMonth)
						? rawMonth
						: "all";
				const closedOnly = url.searchParams.get("closedOnly") === "true";

				const activeFarm = ctx.activeFarm;
				const state = await loadFarmTransactions(ctx.activeFarm.id);
				const filters = {
					blockId,
					phase,
					month,
					recorderId: url.searchParams.get("recorderId") || "all",
					treeQuery: (url.searchParams.get("treeQuery") ?? "")
						.slice(0, 80)
						.trim(),
				};
				const recap = buildFarmRecap(state, activeFarm.id, filters);
				const matchMonth = (date: string) => matchesReportMonth(date, month);
				const users = new Map(state.users.map((row) => [row.id, row.name]));
				const whMap = new Map(
					state.warehouses.map((row) => [row.id, row.name]),
				);
				const grades = new Map(state.grades.map((row) => [row.id, row.name]));
				const buyers = new Map(state.buyers.map((row) => [row.id, row.name]));
				const batches = new Map(state.stockBatches.map((row) => [row.id, row]));
				const shipments = new Map(state.shipments.map((row) => [row.id, row]));
				const sales = new Map(state.sales.map((row) => [row.id, row]));
				const reviews = indexRecordReviews(state.recordReviews);
				const entryLabels = repeatedShipmentLabels(state.shipments);

				const batchRows = state.stockBatches
					.filter((row) => matchMonth(row.recordedAt))
					.map((row) => {
						const metrics = computeBatchMetrics(state, row);
						return {
							batchCode: row.batchCode,
							warehouseName: whMap.get(row.warehouseId) ?? "—",
							gradeName: grades.get(row.gradeId) ?? "—",
							harvestedOn: row.harvestedOn,
							recordedOn: row.recordedAt,
							fruitCount: row.fruitCount,
							weightKg: row.weightKg,
							sentKg: metrics.sentKg,
							receivedKg: metrics.receivedKg,
							billedKg: metrics.soldKg,
							balanceKg: row.isClosed ? 0 : metrics.remainingStockKg,
							isClosed: row.isClosed,
							reviewed: reviews.has("stock_batch:" + row.id),
							rejected: reviews.get("stock_batch:" + row.id) === "rejected",
						};
					});
				const shipmentRows = state.shipments
					.filter((row) => matchMonth(row.shippedOn))
					.sort((a, b) => b.shippedOn.localeCompare(a.shippedOn))
					.flatMap((row) => {
						const lines = state.shipmentItems.filter(
							(line) => line.shipmentId === row.id,
						);
						const status =
							reviews.get("shipment:" + row.id) === "rejected"
								? "Ditolak"
								: !hasCompleteReceipt(lines)
									? "Menunggu penerimaan"
									: reviews.has("shipment:" + row.id)
										? "Selesai"
										: "Menunggu verifikasi";
						return lines.map((line) => {
							const batch = batches.get(line.stockBatchId);
							const finalPrice = getReceivedPrice(line);
							return {
								note: [row.deliveryNoteNo, entryLabels.get(row.id)]
									.filter(Boolean)
									.join(" · "),
								buyer: buyers.get(row.buyerId) ?? "—",
								date: row.shippedOn,
								batch: batch?.batchCode ?? "—",
								grade: grades.get(batch?.gradeId ?? "") ?? "—",
								sentFruit: line.fruitCount,
								sentKg: line.sentKg,
								receivedFruit: line.receivedFruitCount ?? null,
								receivedKg: line.receivedKg,
								status,
								quotedPrice: line.quotedPricePerKg ?? null,
								finalPrice: line.receivedKg == null ? null : finalPrice,
								receivedAmount:
									line.receivedKg == null || finalPrice == null
										? null
										: calculateLineAmount(line.receivedKg, finalPrice),
							};
						});
					});
				const saleRows = state.sales
					.filter((row) => matchMonth(row.soldOn))
					.sort((a, b) => b.soldOn.localeCompare(a.soldOn))
					.map((row) => {
						const delivery = shipments.get(row.shipmentId ?? "");
						const lines = state.saleItems.filter(
							(line) => line.saleId === row.id,
						);
						return {
							invoiceNo: row.invoiceNo,
							buyerName: buyers.get(row.buyerId) ?? "—",
							soldOn: row.soldOn,
							batches: [
								...new Set(
									lines.map(
										(line) => batches.get(line.stockBatchId)?.batchCode ?? "—",
									),
								),
							].join(", "),
							delivery: delivery?.deliveryNoteNo ?? "Langsung",
							shippedOn: delivery?.shippedOn ?? null,
							fruitCount: lines.every((line) => line.fruitCount != null)
								? lines.reduce((sum, line) => sum + (line.fruitCount ?? 0), 0)
								: null,
							totalKg: lines.reduce((sum, line) => sum + line.weightKg, 0),
							totalAmount: row.totalAmount,
							paidAmount: state.payments
								.filter((pay) => pay.saleId === row.id)
								.reduce((sum, pay) => sum + pay.amount, 0),
							paymentStatusLabel: PAYMENT_STATUS_LABELS[row.paymentStatus],
							reviewed: reviews.has("sale:" + row.id),
							rejected: reviews.get("sale:" + row.id) === "rejected",
						};
					});
				const paymentRows = state.payments
					.filter((row) => matchMonth(row.paidOn))
					.sort((a, b) => b.paidOn.localeCompare(a.paidOn))
					.map((row) => {
						const invoice = sales.get(row.saleId);
						return {
							paidOn: row.paidOn,
							invoiceNo: invoice?.invoiceNo ?? "—",
							buyer: buyers.get(invoice?.buyerId ?? "") ?? "—",
							amount: row.amount,
							method: PAYMENT_METHOD_LABELS[row.method] ?? row.method,
							recorder: users.get(row.recordedBy) ?? "—",
							reviewed: reviews.has("payment:" + row.id),
							rejected: reviews.get("payment:" + row.id) === "rejected",
						};
					});
				const {
					blockId: block,
					phase: phaseFilter,
					recorderId,
					treeQuery,
				} = filters;
				const sourceFilters = [
					block !== "all" &&
						"Blok " +
							(recap.blocks.find((row) => row.id === block)?.name ?? block),
					phaseFilter !== "all" &&
						(phaseFilter === "measurement"
							? "Pengukuran"
							: (PHASE_LABELS[phaseFilter as keyof typeof PHASE_LABELS] ??
								phaseFilter)),
					recorderId !== "all" &&
						"Pencatat " + (users.get(recorderId) ?? recorderId),
					treeQuery && "Kode pohon " + treeQuery,
				]
					.filter(Boolean)
					.join(" · ");

				const buffer = await buildRecapWorkbook({
					report,
					farmName: activeFarm.name,
					monthLabel:
						month === "all" ? "Semua periode" : formatIndonesianMonth(month),
					treeRows: recap.rows,
					sourceFilters,
					recap,
					batchRows,
					shipmentRows,
					saleRows,
					paymentRows,
					lossReport: buildRecapLoss(state, activeFarm.id, month, closedOnly),
					auditRows: buildRecapAudit(state, activeFarm.id, month),
				});

				const safeFarmCode = ctx.activeFarm.code
					.toLowerCase()
					.replace(/[^a-z0-9_-]/g, "");
				const filename = `${report}-${safeFarmCode || "kebun"}-${month}.xlsx`;
				return new Response(new Uint8Array(buffer), {
					status: 200,
					headers: {
						"Content-Type":
							"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
						"Content-Disposition": `attachment; filename="${filename}"`,
						"X-Content-Type-Options": "nosniff",
						"Cache-Control": "no-store",
					},
				});
			},
		},
	},
});
