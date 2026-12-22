import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getReceivedPrice, getShipmentAmounts } from "#/lib/shipment-pricing";
import { paymentInputSchema, zodValidator } from "#/lib/validation/schemas";
import { requireFarmRole } from "#/server/services/auth-session";
import {
	hasCompleteReceipt,
	repeatedShipmentLabels,
} from "#/server/services/distribution";
import {
	insertPayment,
	loadFarmTransactions,
	settleShipmentReceipt,
} from "#/server/services/store";
import {
	indexRecordReviews,
	paymentReviewHold,
	shipmentReviewHold,
} from "#/server/services/verification";

export const listSalesFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const ctx = await requireFarmRole(["recording_officer", "supervisor"]);
		const state = await loadFarmTransactions(ctx.activeFarm.id);
		const buyerMap = new Map(state.buyers.map((b) => [b.id, b]));
		const reviews = indexRecordReviews(state.recordReviews);
		const itemsBySale = new Map<string, typeof state.saleItems>();
		for (const si of state.saleItems) {
			const list = itemsBySale.get(si.saleId);
			if (list) list.push(si);
			else itemsBySale.set(si.saleId, [si]);
		}
		const paidBySale = new Map<string, number>();
		for (const p of state.payments) {
			paidBySale.set(p.saleId, (paidBySale.get(p.saleId) ?? 0) + p.amount);
		}

		const relevantSales = state.sales
			.sort((a, b) => b.soldOn.localeCompare(a.soldOn))
			.map((s) => {
				const items = itemsBySale.get(s.id) ?? [];
				const totalKg = items.reduce((sum, si) => sum + si.weightKg, 0);
				const paidAmount = paidBySale.get(s.id) ?? 0;
				return {
					...s,
					reviewStatus: reviews.get("sale:" + s.id) ?? null,
					buyerName: buyerMap.get(s.buyerId)?.name ?? "-",
					totalKg: Math.round(totalKg * 100) / 100,
					paidAmount,
				};
			});

		return {
			session: ctx,
			sales: relevantSales,
		};
	},
);

export const getShipmentPaymentOptionsFn = createServerFn({
	method: "GET",
}).handler(async () => {
	const session = await requireFarmRole(["recording_officer"]);
	const state = await loadFarmTransactions(session.activeFarm.id);
	const buyers = new Map(state.buyers.map((row) => [row.id, row.name]));
	const grades = new Map(state.grades.map((row) => [row.id, row.name]));
	const batches = new Map(state.stockBatches.map((row) => [row.id, row]));
	const referenceLabels = repeatedShipmentLabels(state.shipments);
	const reviews = indexRecordReviews(state.recordReviews);
	const shipments = state.shipments
		.map((shipment) => {
			const lines = state.shipmentItems.filter(
				(line) => line.shipmentId === shipment.id,
			);
			return {
				id: shipment.id,
				shippedOn: shipment.shippedOn,
				name: [
					shipment.deliveryNoteNo,
					buyers.get(shipment.buyerId),
					referenceLabels.get(shipment.id),
				]
					.filter(Boolean)
					.join(" · "),
				...getShipmentAmounts(lines),
				paymentHold: shipmentReviewHold(state, shipment.id, reviews),
				hasLinePrices: lines.some((line) => getReceivedPrice(line) != null),
				ready:
					hasCompleteReceipt(lines) &&
					lines.some(
						(line) =>
							(line.receivedKg ?? 0) > 0 || (line.receivedFruitCount ?? 0) > 0,
					),
				lines: lines.map((line) => {
					const batch = batches.get(line.stockBatchId);
					return {
						id: line.id,
						label: [grades.get(batch?.gradeId ?? ""), batch?.batchCode]
							.filter(Boolean)
							.join(" · "),
						pricePerKg: getReceivedPrice(line),
						receivedKg: line.receivedKg,
						receivedFruitCount: line.receivedFruitCount ?? null,
					};
				}),
				invoices: state.sales
					.filter((sale) => sale.shipmentId === shipment.id)
					.map((sale) => ({ id: sale.id, invoiceNo: sale.invoiceNo })),
			};
		})
		.sort((a, b) => b.shippedOn.localeCompare(a.shippedOn));
	return { session, shipments };
});

export const createShipmentPaymentFn = createServerFn({ method: "POST" })
	.validator(
		zodValidator(
			paymentInputSchema.omit({ saleId: true }).extend({
				requestId: z.string().uuid(),
				shipmentId: z.string().min(1),
				totalAmount: z
					.number()
					.positive()
					.multipleOf(0.01)
					.max(999999999999.99),
			}),
		),
	)
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer"]);
		return settleShipmentReceipt({
			...data,
			farmId: ctx.activeFarm.id,
			recordedBy: ctx.user.id,
		});
	});

export const getSaleDetailFn = createServerFn({ method: "GET" })
	.validator(zodValidator(z.object({ saleId: z.string().min(1) })))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer", "supervisor"]);
		const state = await loadFarmTransactions(ctx.activeFarm.id);
		const targetSale = state.sales.find((s) => s.id === data.saleId);
		if (!targetSale) throw new Error("Data penjualan tidak ditemukan.");

		const saleLineItems = state.saleItems.filter(
			(si) => si.saleId === targetSale.id,
		);
		const buyerObj = state.buyers.find((b) => b.id === targetSale.buyerId);
		const batchMap = new Map(state.stockBatches.map((b) => [b.id, b]));
		const items = saleLineItems.map((si) => ({
			...si,
			batchCode: batchMap.get(si.stockBatchId)?.batchCode ?? "-",
		}));

		const reviews = indexRecordReviews(state.recordReviews);
		const payments = state.payments
			.filter((p) => p.saleId === targetSale.id)
			.sort((a, b) => b.paidOn.localeCompare(a.paidOn))
			.map((p) => ({
				...p,
				review: state.recordReviews.find(
					(row) => row.tableName === "payment" && row.recordId === p.id,
				),
			}));
		const paidAmount = payments.reduce((sum, p) => sum + p.amount, 0);

		return {
			session: ctx,
			sale: targetSale,
			deliveryNote:
				state.shipments.find((row) => row.id === targetSale.shipmentId)
					?.deliveryNoteNo ?? null,
			review: state.recordReviews.find(
				(row) => row.tableName === "sale" && row.recordId === targetSale.id,
			),
			paymentHold: paymentReviewHold(state, targetSale, reviews),
			buyerName: buyerObj?.name ?? "-",
			items,
			payments,
			paidAmount,
			remainingAmount: Math.max(0, targetSale.totalAmount - paidAmount),
		};
	});

export const createPaymentFn = createServerFn({ method: "POST" })
	.validator(zodValidator(paymentInputSchema))
	.handler(async ({ data }) => {
		const ctx = await requireFarmRole(["recording_officer"]);
		return await insertPayment({
			requestId: data.requestId,
			farmId: ctx.activeFarm.id,
			saleId: data.saleId,
			paidOn: data.paidOn,
			amount: data.amount,
			method: data.method,
			recordedBy: ctx.user.id,
		});
	});
