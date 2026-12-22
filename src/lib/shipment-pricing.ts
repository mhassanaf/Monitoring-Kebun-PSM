import type { ShipmentItemRow } from "#/db/types";

export function calculateLineAmount(weightKg: number, pricePerKg: number) {
	if (!Number.isFinite(weightKg * 100) || !Number.isFinite(pricePerKg * 100))
		return 0;
	const weight = BigInt(Math.round(weightKg * 100));
	const price = BigInt(Math.round(pricePerKg * 100));
	return Number((weight * price + 50n) / 100n) / 100;
}

export function getReceivedPrice(line: ShipmentItemRow) {
	return line.finalPricePerKg ?? line.quotedPricePerKg ?? null;
}

export function getShipmentReceiptVersion(lines: readonly ShipmentItemRow[]) {
	return JSON.stringify(
		[...lines]
			.sort((a, b) => a.id.localeCompare(b.id))
			.map((line) => [
				line.id,
				line.sentKg,
				line.fruitCount,
				line.quotedPricePerKg ?? null,
				line.receivedKg,
				line.receivedFruitCount ?? null,
				line.finalPricePerKg ?? null,
			]),
	);
}

export function getShipmentAmounts(lines: readonly ShipmentItemRow[]) {
	let quoted = 0;
	let received = 0;
	let hasQuotedPrice = lines.length > 0;
	let hasReceivedPrice = lines.some((line) => getReceivedPrice(line) != null);
	for (const line of lines) {
		const price = getReceivedPrice(line);
		if (line.quotedPricePerKg == null) hasQuotedPrice = false;
		else
			quoted += Math.round(
				calculateLineAmount(line.sentKg, line.quotedPricePerKg) * 100,
			);
		if (line.receivedKg == null || (line.receivedKg > 0 && price == null))
			hasReceivedPrice = false;
		else if (price != null)
			received += Math.round(calculateLineAmount(line.receivedKg, price) * 100);
	}
	return {
		quotedAmount: hasQuotedPrice ? quoted / 100 : null,
		receivedAmount: hasReceivedPrice ? received / 100 : null,
	};
}
