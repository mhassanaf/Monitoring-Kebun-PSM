import type { ShipmentItemRow, ShipmentRow } from "#/db/types";

type ShipmentReference = Pick<
	ShipmentRow,
	"buyerId" | "deliveryNoteNo" | "shippedOn"
>;

export function shipmentReferenceKey(shipment: ShipmentReference) {
	return JSON.stringify([
		shipment.buyerId,
		shipment.shippedOn,
		shipment.deliveryNoteNo.trim().toLowerCase(),
	]);
}

// Shipments passed here are already scoped to one farm.
export function repeatedShipmentLabels(shipments: readonly ShipmentRow[]) {
	const firstByReference = new Map<string, string>();
	const labels = new Map<string, string>();
	for (const shipment of shipments) {
		const key = shipmentReferenceKey(shipment);
		const firstId = firstByReference.get(key);
		if (firstId) {
			labels.set(firstId, `Entri ${firstId.slice(-8)}`);
			labels.set(shipment.id, `Entri ${shipment.id.slice(-8)}`);
		} else {
			firstByReference.set(key, shipment.id);
		}
	}
	return labels;
}

export function hasCompleteReceipt(lines: readonly ShipmentItemRow[]) {
	return (
		lines.length > 0 &&
		lines.every(
			(line) =>
				line.receivedKg != null &&
				(line.fruitCount == null || line.receivedFruitCount != null),
		)
	);
}
