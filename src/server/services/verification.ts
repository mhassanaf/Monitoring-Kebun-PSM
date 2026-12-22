import type {
	PsmDatabaseState,
	RecordReviewRow,
	ReviewableTable,
	SaleRow,
} from "#/db/types";
import { getShipmentReceiptVersion } from "#/lib/shipment-pricing";

export function indexRecordReviews(reviews: readonly RecordReviewRow[]) {
	return new Map(
		reviews.map((review) => [
			[review.tableName, review.recordId].join(":"),
			review.status,
		]),
	);
}

export function findSupplyChainRecord(
	state: PsmDatabaseState,
	table: ReviewableTable,
	id: string,
) {
	switch (table) {
		case "stock_batch":
			return state.stockBatches.find((row) => row.id === id);
		case "shipment":
			return state.shipments.find((row) => row.id === id);
		case "sale":
			return state.sales.find((row) => row.id === id);
		case "payment":
			return state.payments.find((row) => row.id === id);
	}
}

export function getReviewVersion(
	state: PsmDatabaseState,
	table: ReviewableTable,
	id: string,
) {
	const record = findSupplyChainRecord(state, table, id);
	const review = state.recordReviews.find(
		(row) => row.tableName === table && row.recordId === id,
	);
	const lines =
		table === "shipment"
			? getShipmentReceiptVersion(
					state.shipmentItems.filter((line) => line.shipmentId === id),
				)
			: null;
	const values =
		record && "batchCode" in record
			? [record.fruitCount, record.weightKg]
			: record;
	return JSON.stringify([values, lines, review]);
}

type ReviewIndex = ReturnType<typeof indexRecordReviews>;
export function shipmentReviewHold(
	state: PsmDatabaseState,
	shipmentId: string,
	reviews: ReviewIndex,
) {
	if (reviews.get("shipment:" + shipmentId) === "rejected")
		return "Surat jalan ditolak. Selesaikan verifikasi distribusi sebelum mencatat pembayaran.";
	if (
		state.shipmentItems.some(
			(line) =>
				line.shipmentId === shipmentId &&
				reviews.get("stock_batch:" + line.stockBatchId) === "rejected",
		)
	)
		return "Stok pada surat jalan ditolak. Selesaikan verifikasi stok sebelum mencatat pembayaran.";
	return null;
}

export function paymentReviewHold(
	state: PsmDatabaseState,
	invoice: SaleRow,
	reviews: ReviewIndex,
) {
	if (reviews.get("sale:" + invoice.id) === "rejected")
		return "Tagihan ditolak. Selesaikan verifikasi tagihan sebelum mencatat pembayaran.";
	const shipmentHold =
		invoice.shipmentId &&
		shipmentReviewHold(state, invoice.shipmentId, reviews);
	if (shipmentHold) return shipmentHold;
	if (
		state.saleItems.some(
			(line) =>
				line.saleId === invoice.id &&
				reviews.get("stock_batch:" + line.stockBatchId) === "rejected",
		)
	)
		return "Stok pada tagihan ditolak. Selesaikan verifikasi stok sebelum mencatat pembayaran.";
	if (
		state.payments.some(
			(row) =>
				row.saleId === invoice.id &&
				reviews.get("payment:" + row.id) === "rejected",
		)
	)
		return "Ada pembayaran yang ditolak. Periksa catatan tersebut sebelum menambah pembayaran.";
	return null;
}

// Use transaction data already scoped to a single farm.
export function pendingTransactionReviews(state: PsmDatabaseState) {
	const reviewed = indexRecordReviews(state.recordReviews);
	const needsReview = (key: string) =>
		!reviewed.has(key) || reviewed.get(key) === "rejected";
	return {
		stockBatches: state.stockBatches.filter((batch) =>
			needsReview("stock_batch:" + batch.id),
		),
		shipments: state.shipments.filter((shipment) =>
			needsReview("shipment:" + shipment.id),
		),
		sales: state.sales.filter((sale) => needsReview("sale:" + sale.id)),
		payments: state.payments.filter((payment) =>
			needsReview("payment:" + payment.id),
		),
	};
}
