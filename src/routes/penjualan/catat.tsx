import {
	createFileRoute,
	Link,
	redirect,
	useNavigate,
} from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { z } from "zod";
import {
	DateQuickPicker,
	getTodayIso,
} from "#/components/features/DateQuickPicker";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { FormPanel } from "#/components/features/FormPanel";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { formatIndonesianDate, formatKg, formatRupiah } from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import {
	createShipmentPaymentFn,
	getShipmentPaymentOptionsFn,
} from "#/server/functions/sales";

export const Route = createFileRoute("/penjualan/catat")({
	validateSearch: z.object({ shipmentId: z.string().optional() }),
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return getShipmentPaymentOptionsFn();
	},
	component: ShipmentPaymentPage,
});

function ShipmentPaymentPage() {
	const { shipments } = Route.useLoaderData();
	const { shipmentId } = Route.useSearch();
	const navigate = Route.useNavigate();
	const selected = shipments.find((row) => row.id === shipmentId);
	const options = shipments.filter(
		(row) => row.ready && !row.paymentHold && !row.invoices.length,
	);
	return (
		<WorkspaceShell title="Catat pembayaran" backTo="/penjualan">
			<FormPanel title="Surat jalan">
				<label className="ui-field">
					Pilih surat jalan
					<select
						className="ui-input"
						value={selected?.id ?? ""}
						onChange={(event) => {
							const id = event.currentTarget.value;
							void navigate({
								search: { shipmentId: id || undefined },
								replace: true,
							});
						}}
					>
						<option value="">Pilih pengiriman yang siap dibayar</option>
						{selected && !options.includes(selected) && (
							<option value={selected.id}>{selected.name}</option>
						)}
						{options.map((row) => (
							<option key={row.id} value={row.id}>
								{row.name} · {formatIndonesianDate(row.shippedOn)}
							</option>
						))}
					</select>
				</label>
				{!selected && !options.length && (
					<p className="text-sm text-muted">
						Surat jalan muncul setelah penerimaan semua grade di toko dicatat
						dari menu Distribusi.
					</p>
				)}
				{shipmentId && !selected && (
					<p className="text-sm text-muted">
						Surat jalan tidak ditemukan di kebun aktif.
					</p>
				)}
				{selected?.invoices.map((invoice) => (
					<Link
						key={invoice.id}
						to="/penjualan/$saleId/pembayaran"
						params={{ saleId: invoice.id }}
						className="ui-button ui-button--secondary justify-self-start"
					>
						Buka tagihan {invoice.invoiceNo}
					</Link>
				))}
				{selected?.paymentHold && (
					<p className="ui-alert ui-alert--error">{selected.paymentHold}</p>
				)}
				{selected &&
					!selected.paymentHold &&
					!selected.ready &&
					!selected.invoices.length && (
						<p className="text-sm text-muted">
							Pembayaran tersedia setelah penerimaan semua grade lengkap dan ada
							buah yang diterima.
						</p>
					)}
			</FormPanel>
			{selected?.ready &&
				!selected.paymentHold &&
				!selected.invoices.length && (
					<PaymentForm key={selected.id} shipment={selected} />
				)}
		</WorkspaceShell>
	);
}

function PaymentForm({
	shipment,
}: {
	shipment: Awaited<
		ReturnType<typeof getShipmentPaymentOptionsFn>
	>["shipments"][number];
}) {
	const navigate = useNavigate();
	const [paidOn, setPaidOn] = useState(() => {
		const today = getTodayIso();
		return shipment.shippedOn > today ? shipment.shippedOn : today;
	});
	const [partial, setPartial] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const request = useRef<{ id: string; signature: string } | null>(null);

	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (saving) return;
		const data = new FormData(event.currentTarget);
		const amount =
			shipment.receivedAmount != null && !partial
				? shipment.receivedAmount
				: Number(data.get("amount"));
		const totalAmount =
			shipment.receivedAmount ?? (partial ? Number(data.get("total")) : amount);
		const method = data.get("method") === "tunai" ? "tunai" : "transfer";
		const signature = JSON.stringify([paidOn, amount, totalAmount, method]);
		if (!paidOn || paidOn < shipment.shippedOn) {
			setError("Tanggal bayar tidak boleh sebelum tanggal pengiriman.");
			return;
		}
		if (partial && totalAmount <= amount) {
			setError(
				"Untuk pembayaran sebagian, total tagihan harus lebih besar dari nominal bayar.",
			);
			return;
		}
		setError(null);
		setSaving(true);
		try {
			if (request.current?.signature !== signature)
				request.current = { id: crypto.randomUUID(), signature };
			const result = await createShipmentPaymentFn({
				data: {
					requestId: request.current.id,
					shipmentId: shipment.id,
					paidOn,
					amount,
					method,
					totalAmount,
				},
			});
			await navigate({
				to: "/penjualan/$saleId/pembayaran",
				params: { saleId: result.saleId },
			});
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Pembayaran belum tersimpan.",
			);
		} finally {
			setSaving(false);
		}
	}

	return (
		<div className="ui-form-columns">
			<section
				className="ui-panel ui-form-panel ui-form-side"
				aria-labelledby="payment-receipt-heading"
			>
				<h2 id="payment-receipt-heading">Penerimaan toko</h2>
				{shipment.receivedAmount != null && (
					<p className="ui-form-summary">
						<span>Total tagihan</span>
						<strong>{formatRupiah(shipment.receivedAmount)}</strong>
					</p>
				)}
				<details
					className="ui-disclosure ui-form-details"
					open={
						shipment.hasLinePrices && shipment.receivedAmount == null
							? true
							: undefined
					}
				>
					<summary>Rincian grade dan harga</summary>
					<dl className="divide-y divide-border">
						{shipment.lines.map((line) => (
							<div
								key={line.id}
								className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
							>
								<dt className="min-w-0 text-sm font-semibold break-words">
									{line.label}
								</dt>
								<dd className="text-sm tabular-nums text-muted">
									{line.receivedFruitCount != null && (
										<>{line.receivedFruitCount} buah · </>
									)}
									{formatKg(line.receivedKg ?? 0, 2)}
									{line.pricePerKg != null && (
										<> · {formatRupiah(line.pricePerKg)}/kg</>
									)}
								</dd>
							</div>
						))}
					</dl>
					{(shipment.receivedAmount != null || shipment.hasLinePrices) && (
						<Link
							to="/distribusi/$shipmentId"
							params={{ shipmentId: shipment.id }}
							className="ui-text-action justify-self-start"
						>
							Tinjau harga penerimaan
						</Link>
					)}
				</details>
			</section>
			{shipment.hasLinePrices && shipment.receivedAmount == null ? (
				<p className="ui-empty ui-form-main">
					Lengkapi harga akhir semua grade di Distribusi.
				</p>
			) : (
				<form className="ui-form-main ui-form-enter" onSubmit={save}>
					<FormPanel title="Pembayaran toko" disabled={saving}>
						<FormErrorBox message={error} />
						<DateQuickPicker
							label="Tanggal bayar"
							value={paidOn}
							onChange={setPaidOn}
						/>
						<div className="ui-form-grid">
							{shipment.receivedAmount != null && !partial ? (
								<div className="ui-field">
									<span>Nominal bayar (Rp)</span>
									<span className="ui-input ui-input--readout">
										{formatRupiah(shipment.receivedAmount)}
									</span>
								</div>
							) : (
								<label className="ui-field">
									Nominal bayar (Rp)
									<input
										className="ui-input"
										name="amount"
										type="number"
										inputMode="decimal"
										min="0.01"
										max="999999999999.99"
										step="0.01"
										required
									/>
								</label>
							)}
							<label className="ui-field">
								Metode pembayaran
								<select name="method" className="ui-input">
									<option value="transfer">Transfer</option>
									<option value="tunai">Tunai</option>
								</select>
							</label>
						</div>
						<label className="payment-partial-option">
							<input
								type="checkbox"
								checked={partial}
								aria-labelledby="partial-payment-label"
								aria-describedby="partial-payment-help"
								onChange={(event) => setPartial(event.currentTarget.checked)}
							/>
							<span className="grid min-w-0 gap-0.5">
								<span id="partial-payment-label">Pembayaran sebagian</span>
								<span
									id="partial-payment-help"
									className="text-meta font-normal text-muted"
								>
									Centang jika masih ada sisa tagihan.
								</span>
							</span>
						</label>
						{partial && shipment.receivedAmount == null && (
							<label className="ui-field">
								Total tagihan (Rp)
								<input
									className="ui-input"
									name="total"
									type="number"
									inputMode="decimal"
									min="0.01"
									max="999999999999.99"
									step="0.01"
									required
								/>
							</label>
						)}
						<button
							className="ui-button ui-button--primary w-full sm:w-auto sm:justify-self-end"
							type="submit"
							disabled={saving}
						>
							{saving ? "Menyimpan..." : "Simpan pembayaran"}
						</button>
					</FormPanel>
				</form>
			)}
		</div>
	);
}
