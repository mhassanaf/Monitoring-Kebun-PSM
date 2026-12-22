import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getShipmentAmounts } from "#/lib/shipment-pricing";
import { zodValidator } from "#/lib/validation/schemas";
import { requireFarmRole } from "#/server/services/auth-session";
import {
	hasCompleteReceipt,
	repeatedShipmentLabels,
} from "#/server/services/distribution";
import { loadFarmTransactions } from "#/server/services/store";
import {
	indexRecordReviews,
	shipmentReviewHold,
} from "#/server/services/verification";

export const listDistributionsFn = createServerFn({ method: "GET" })
	.validator(
		zodValidator(
			z.object({
				q: z.string().max(100).default(""),
				batchId: z.string().optional(),
				page: z.number().int().min(1).default(1),
			}),
		),
	)
	.handler(async ({ data }) => {
		const session = await requireFarmRole(["recording_officer", "supervisor"]);
		const state = await loadFarmTransactions(session.activeFarm.id);
		const buyers = new Map(state.buyers.map((row) => [row.id, row.name]));
		const reviews = indexRecordReviews(state.recordReviews);
		const labels = repeatedShipmentLabels(state.shipments);
		const byShipment = new Map<string, typeof state.shipmentItems>();
		for (const line of state.shipmentItems) {
			const group = byShipment.get(line.shipmentId);
			if (group) group.push(line);
			else byShipment.set(line.shipmentId, [line]);
		}
		const query = data.q.trim().toLocaleLowerCase("id");
		const rows = state.shipments
			.flatMap((shipment) => {
				const lines = byShipment.get(shipment.id) ?? [];
				const buyerName = buyers.get(shipment.buyerId) ?? "-";
				if (
					data.batchId &&
					!lines.some((line) => line.stockBatchId === data.batchId)
				)
					return [];
				if (
					query &&
					![shipment.deliveryNoteNo, buyerName].some((value) =>
						value.toLocaleLowerCase("id").includes(query),
					)
				)
					return [];
				return [
					{
						id: shipment.id,
						deliveryNoteNo: shipment.deliveryNoteNo,
						shippedOn: shipment.shippedOn,
						recordedAt: shipment.recordedAt,
						entryLabel: labels.get(shipment.id),
						buyerName,
						lineCount: lines.length,
						sentKg: lines.reduce((total, line) => total + line.sentKg, 0),
						receiptComplete: hasCompleteReceipt(lines),
						reviewStatus: reviews.get("shipment:" + shipment.id) ?? null,
					},
				];
			})
			.sort(
				(a, b) =>
					b.shippedOn.localeCompare(a.shippedOn) ||
					b.recordedAt.localeCompare(a.recordedAt),
			);
		const pageSize = 20;
		const pages = Math.max(1, Math.ceil(rows.length / pageSize));
		const page = Math.min(data.page, pages);
		return {
			session,
			rows: rows.slice((page - 1) * pageSize, page * pageSize),
			total: rows.length,
			page,
			pages,
		};
	});

export const getDistributionFn = createServerFn({ method: "GET" })
	.validator(zodValidator(z.object({ shipmentId: z.string().min(1) })))
	.handler(async ({ data }) => {
		const session = await requireFarmRole(["recording_officer", "supervisor"]);
		const state = await loadFarmTransactions(session.activeFarm.id);
		const shipment = state.shipments.find((row) => row.id === data.shipmentId);
		if (!shipment)
			throw new Error("Surat jalan tidak ditemukan di kebun aktif.");
		const grades = new Map(state.grades.map((grade) => [grade.id, grade.name]));
		const batches = new Map(
			state.stockBatches.map((batch) => [batch.id, batch]),
		);
		const lines = state.shipmentItems.filter(
			(line) => line.shipmentId === shipment.id,
		);
		return {
			session,
			shipment,
			buyerName:
				state.buyers.find((buyer) => buyer.id === shipment.buyerId)?.name ??
				"-",
			lines: lines.map((line) => {
				const batch = batches.get(line.stockBatchId);
				return {
					...line,
					label: [grades.get(batch?.gradeId ?? ""), batch?.batchCode]
						.filter(Boolean)
						.join(" · "),
				};
			}),
			amounts: getShipmentAmounts(lines),
			receiptComplete: hasCompleteReceipt(lines),
			review: state.recordReviews.find(
				(row) => row.tableName === "shipment" && row.recordId === shipment.id,
			),
			paymentHold: shipmentReviewHold(
				state,
				shipment.id,
				indexRecordReviews(state.recordReviews),
			),
			invoices: state.sales
				.filter((row) => row.shipmentId === shipment.id)
				.map((row) => ({
					id: row.id,
					invoiceNo: row.invoiceNo,
					fromShipmentReceipt: row.fromShipmentReceipt,
				})),
		};
	});
