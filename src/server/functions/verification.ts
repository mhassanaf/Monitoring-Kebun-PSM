import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { formatKg, formatRupiah } from "#/lib/glossary";
import { getReceivedPrice } from "#/lib/shipment-pricing";
import {
	correctionInputSchema,
	supplyChainReviewTableSchema,
	zodValidator,
} from "#/lib/validation/schemas";
import { requireFarmRole } from "#/server/services/auth-session";
import {
	hasCompleteReceipt,
	repeatedShipmentLabels,
} from "#/server/services/distribution";
import {
	applyRecordCorrection,
	loadFarmTransactions,
	saveRecordReview,
} from "#/server/services/store";
import {
	findSupplyChainRecord,
	getReviewVersion,
	pendingTransactionReviews,
} from "#/server/services/verification";

const reviewTargetSchema = z.object({
	tableName: supplyChainReviewTableSchema,
	recordId: z.string().min(1),
	expectedVersion: z.string().min(1).max(32000),
});

export interface VerificationQueueItem {
	tableName: z.infer<typeof supplyChainReviewTableSchema>;
	recordId: string;
	title: string;
	subtitle: string;
	occurredOn: string;
	recordedAt: string;
	recordedBy: string;
	recordedByName: string;
	isOwnRecord: boolean;
	awaitingReceipt?: boolean;
}

export const listVerificationQueueFn = createServerFn({
	method: "GET",
})
	.validator(zodValidator(z.object({ finished: z.boolean() })))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		const state = await loadFarmTransactions(ctx.activeFarm.id);

		const userMap = new Map(state.users.map((u) => [u.id, u.name]));
		const buyerMap = new Map(state.buyers.map((b) => [b.id, b.name]));
		const queue: VerificationQueueItem[] = [];

		const pending = pendingTransactionReviews(state);
		const pendingIds = {
			stock_batch: new Set(pending.stockBatches.map((row) => row.id)),
			shipment: new Set(pending.shipments.map((row) => row.id)),
			sale: new Set(pending.sales.map((row) => row.id)),
			payment: new Set(pending.payments.map((row) => row.id)),
		};
		const shipmentLabels = repeatedShipmentLabels(state.shipments);
		for (const sb of data.finished
			? state.stockBatches.filter((row) => !pendingIds.stock_batch.has(row.id))
			: pending.stockBatches) {
			queue.push({
				tableName: "stock_batch",
				recordId: sb.id,
				title: `${sb.batchCode} · ${sb.fruitCount} buah · ${formatKg(sb.weightKg)}`,
				subtitle: "Stok Batch",
				occurredOn: sb.harvestedOn,
				recordedAt: sb.recordedAt,
				recordedBy: sb.recordedBy,
				recordedByName: userMap.get(sb.recordedBy) ?? sb.recordedBy,
				isOwnRecord: sb.recordedBy === ctx.user.id,
			});
		}

		for (const sh of data.finished
			? state.shipments.filter((row) => !pendingIds.shipment.has(row.id))
			: pending.shipments) {
			const items = state.shipmentItems.filter((si) => si.shipmentId === sh.id);
			const sentTotal = items.reduce((s, i) => s + i.sentKg, 0);
			const pendingReceipt = !hasCompleteReceipt(items);
			const recTotal = items.reduce((s, i) => s + (i.receivedKg ?? 0), 0);
			queue.push({
				tableName: "shipment",
				awaitingReceipt: pendingReceipt,
				recordId: sh.id,
				title: `${sh.deliveryNoteNo} · Kirim ${formatKg(sentTotal, 2)} · Terima ${formatKg(recTotal, 2)}${pendingReceipt ? " (penerimaan belum lengkap)" : ""}`,
				subtitle: [
					`Distribusi ke ${buyerMap.get(sh.buyerId) ?? "-"}`,
					shipmentLabels.get(sh.id),
				]
					.filter(Boolean)
					.join(" · "),
				occurredOn: sh.shippedOn,
				recordedAt: sh.recordedAt,
				recordedBy: sh.recordedBy,
				recordedByName: userMap.get(sh.recordedBy) ?? sh.recordedBy,
				isOwnRecord: sh.recordedBy === ctx.user.id,
			});
		}

		for (const sl of data.finished
			? state.sales.filter((row) => !pendingIds.sale.has(row.id))
			: pending.sales) {
			queue.push({
				tableName: "sale",
				recordId: sl.id,
				title: `${sl.invoiceNo} · ${buyerMap.get(sl.buyerId) ?? "-"} · ${formatRupiah(sl.totalAmount)}`,
				subtitle: sl.fromShipmentReceipt ? "Tagihan distribusi" : "Penjualan",
				occurredOn: sl.soldOn,
				recordedAt: sl.recordedAt,
				recordedBy: sl.recordedBy,
				recordedByName: userMap.get(sl.recordedBy) ?? sl.recordedBy,
				isOwnRecord: sl.recordedBy === ctx.user.id,
			});
		}

		for (const py of data.finished
			? state.payments.filter((row) => !pendingIds.payment.has(row.id))
			: pending.payments) {
			const parentSale = state.sales.find((s) => s.id === py.saleId);
			if (!parentSale) continue;
			queue.push({
				tableName: "payment",
				recordId: py.id,
				title: `${parentSale.invoiceNo} · ${formatRupiah(py.amount)} (${py.method})`,
				subtitle: "Pembayaran",
				occurredOn: py.paidOn,
				recordedAt: py.recordedAt,
				recordedBy: py.recordedBy,
				recordedByName: userMap.get(py.recordedBy) ?? py.recordedBy,
				isOwnRecord: py.recordedBy === ctx.user.id,
			});
		}

		queue.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));

		return {
			session: ctx,
			queue: queue.map((item) => {
				const review = state.recordReviews.find(
					(row) =>
						row.tableName === item.tableName && row.recordId === item.recordId,
				);
				return {
					...item,
					expectedVersion: getReviewVersion(
						state,
						item.tableName,
						item.recordId,
					),
					rejectionReason: review?.status === "rejected" ? review.note : null,
				};
			}),
		};
	});

export const approveRecordFn = createServerFn({ method: "POST" })
	.validator(zodValidator(reviewTargetSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		return saveRecordReview(
			{
				tableName: data.tableName,
				recordId: data.recordId,
				reviewedBy: ctx.user.id,
				status: "verified",
			},
			true,
			{ farmId: ctx.activeFarm.id, expectedVersion: data.expectedVersion },
		);
	});

export const rejectRecordFn = createServerFn({ method: "POST" })
	.validator(
		zodValidator(
			reviewTargetSchema.extend({
				reason: z
					.string()
					.trim()
					.min(3, "Isi alasan penolakan minimal 3 karakter.")
					.max(300),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		return saveRecordReview(
			{
				tableName: data.tableName,
				recordId: data.recordId,
				reviewedBy: ctx.user.id,
				status: "rejected",
				note: data.reason,
			},
			false,
			{ farmId: ctx.activeFarm.id, expectedVersion: data.expectedVersion },
		);
	});

export const getRecordForCorrectionFn = createServerFn({ method: "GET" })
	.validator(
		zodValidator(
			z.object({
				tableName: supplyChainReviewTableSchema,
				recordId: z.string().min(1),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		const state = await loadFarmTransactions(ctx.activeFarm.id);

		const record = findSupplyChainRecord(state, data.tableName, data.recordId);
		if (!record) throw new Error("Catatan tidak ditemukan pada kebun aktif.");
		if (record.recordedBy === ctx.user.id) {
			throw new Error(
				"Supervisor harus berbeda dari pencatat untuk melakukan koreksi.",
			);
		}

		const currentReview = state.recordReviews.find(
			(row) =>
				row.tableName === data.tableName && row.recordId === data.recordId,
		);
		const details = {
			expectedVersion: getReviewVersion(state, data.tableName, data.recordId),
			rejectionReason:
				currentReview?.status === "rejected" ? currentReview.note : null,
		};

		if (data.tableName === "stock_batch") {
			const rec = state.stockBatches.find((r) => r.id === data.recordId);
			if (!rec) throw new Error("Batch stok tidak ditemukan.");
			return {
				session: ctx,
				...details,
				tableName: data.tableName,
				recordId: rec.id,
				subtitle: `${rec.batchCode} · Stok Batch`,
				fields: [
					{
						key: "fruitCount",
						label: "Jumlah buah",
						unit: "buah",
						type: "number" as const,
						oldValue: rec.fruitCount,
					},
					{
						key: "weightKg",
						label: "Berat stok",
						unit: "kg",
						type: "number" as const,
						oldValue: rec.weightKg,
					},
				],
			};
		}

		if (data.tableName === "shipment") {
			const sh = state.shipments.find((r) => r.id === data.recordId);
			const items = state.shipmentItems.filter(
				(si) => si.shipmentId === data.recordId,
			);
			if (!sh || !items.length)
				throw new Error("Data distribusi tidak ditemukan.");
			return {
				session: ctx,
				...details,
				tableName: data.tableName,
				recordId: sh.id,
				subtitle: `${sh.deliveryNoteNo} · Distribusi`,
				quantitiesLocked: state.sales.some(
					(invoice) => invoice.shipmentId === sh.id,
				),
				priceLocked:
					state.sales.some(
						(invoice) =>
							invoice.shipmentId === sh.id && !invoice.fromShipmentReceipt,
					) &&
					!state.sales.some(
						(invoice) =>
							invoice.shipmentId === sh.id && invoice.fromShipmentReceipt,
					),
				fields: items.flatMap((item) => {
					const batch = state.stockBatches.find(
						(b) => b.id === item.stockBatchId,
					);
					return [
						{
							key: "sentKg:" + item.id,
							label: "Jumlah kirim · " + batch?.batchCode,
							unit: "kg",
							type: "number" as const,
							oldValue: item.sentKg,
						},
						{
							key: "receivedKg:" + item.id,
							label: "Jumlah diterima · " + batch?.batchCode,
							unit: "kg",
							type: "number" as const,
							oldValue: item.receivedKg ?? "",
						},
						...(item.fruitCount == null
							? []
							: [
									{
										key: "fruitCount:" + item.id,
										label: "Buah dikirim · " + batch?.batchCode,
										unit: "buah",
										type: "number" as const,
										oldValue: item.fruitCount,
									},
									{
										key: "receivedFruitCount:" + item.id,
										label: "Buah diterima · " + batch?.batchCode,
										unit: "buah",
										type: "number" as const,
										oldValue: item.receivedFruitCount ?? "",
									},
								]),
						...(getReceivedPrice(item) == null
							? []
							: [
									{
										key: "finalPricePerKg:" + item.id,
										label: "Harga penerimaan · " + batch?.batchCode,
										type: "number" as const,
										unit: "Rp/kg",
										oldValue: getReceivedPrice(item) ?? "",
									},
								]),
					];
				}),
			};
		}

		if (data.tableName === "sale") {
			const rec = state.sales.find((r) => r.id === data.recordId);
			if (!rec) throw new Error("Data penjualan tidak ditemukan.");
			return {
				session: ctx,
				...details,
				tableName: data.tableName,
				recordId: rec.id,
				subtitle: `${rec.invoiceNo} · Tagihan`,
				fields: [
					{
						key: "totalAmount",
						label: "Total tagihan",
						unit: "Rp",
						type: "number" as const,
						oldValue: rec.totalAmount,
					},
				],
			};
		}

		const rec = state.payments.find((r) => r.id === data.recordId);
		if (!rec) throw new Error("Data pembayaran tidak ditemukan.");
		return {
			session: ctx,
			...details,
			tableName: data.tableName,
			recordId: rec.id,
			subtitle: `Pembayaran · ${rec.paidOn}`,
			fields: [
				{
					key: "amount",
					label: "Nominal pembayaran",
					unit: "Rp",
					type: "number" as const,
					oldValue: rec.amount,
				},
			],
		};
	});

export const submitCorrectionFn = createServerFn({ method: "POST" })
	.validator(
		zodValidator(
			correctionInputSchema.extend({
				expectedVersion: reviewTargetSchema.shape.expectedVersion,
				newValues: z
					.record(z.string(), z.number())
					.refine(
						(values) => Object.keys(values).length > 0,
						"Ubah setidaknya satu nilai atau gunakan Verifikasi jika datanya sudah benar.",
					),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["supervisor"]);
		return applyRecordCorrection({
			tableName: data.tableName,
			recordId: data.recordId,
			supervisorId: ctx.user.id,
			reason: data.reason,
			newValues: data.newValues,
			scope: {
				farmId: ctx.activeFarm.id,
				expectedVersion: data.expectedVersion,
			},
		});
	});
