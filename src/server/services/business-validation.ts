import type { PaymentStatus } from "#/db/types";

export interface ValidationResult {
	ok: boolean;
	error?: string;
}

export function calculateWeightDifferenceKg(
	beforeKg: number,
	afterKg: number,
): number {
	return (Math.round(beforeKg * 100) - Math.round(afterKg * 100)) / 100;
}

export function calculatePaymentStatus(
	totalPaid: number,
	totalAmount: number,
): PaymentStatus {
	if (totalPaid <= 0) return "unpaid";
	if (Math.round(totalPaid * 100) >= Math.round(totalAmount * 100))
		return "paid";
	return "partial";
}

export function validateShipmentQuantity(
	sentKg: number,
	remainingStockKg: number,
): ValidationResult {
	if (sentKg <= 0) {
		return { ok: false, error: "Jumlah kirim harus lebih dari 0 kg." };
	}
	if (sentKg > remainingStockKg) {
		return {
			ok: false,
			error: `Jumlah kirim (${sentKg} kg) melebihi sisa stok batch (${remainingStockKg} kg).`,
		};
	}
	return { ok: true };
}

export function validateReceivedQuantity(
	receivedKg: number,
	sentKg: number,
): ValidationResult {
	if (receivedKg < 0) {
		return { ok: false, error: "Jumlah diterima tidak boleh negatif." };
	}
	if (receivedKg > sentKg) {
		return {
			ok: false,
			error: `Jumlah diterima (${receivedKg} kg) melebihi jumlah kirim (${sentKg} kg).`,
		};
	}
	return { ok: true };
}

export function validateSaleQuantity(
	soldKg: number,
	availableKg: number,
): ValidationResult {
	if (soldKg <= 0) {
		return { ok: false, error: "Jumlah jual harus lebih dari 0 kg." };
	}
	if (soldKg > availableKg) {
		return {
			ok: false,
			error: `Jumlah jual (${soldKg} kg) melebihi jumlah tersedia/diterima (${availableKg} kg).`,
		};
	}
	return { ok: true };
}

export function validatePaymentAmount(
	amount: number,
	alreadyPaid: number,
	totalAmount: number,
): ValidationResult {
	if (amount <= 0) {
		return { ok: false, error: "Nominal pembayaran harus lebih dari Rp 0." };
	}
	if (
		Math.round(alreadyPaid * 100) + Math.round(amount * 100) >
		Math.round(totalAmount * 100)
	) {
		const remaining = Math.max(0, totalAmount - alreadyPaid);
		return {
			ok: false,
			error: `Total pembayaran melebihi total tagihan. Sisa tagihan Rp ${remaining.toLocaleString("id-ID")}.`,
		};
	}
	return { ok: true };
}
