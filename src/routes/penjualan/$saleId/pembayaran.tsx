import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { useRef, useState } from "react";
import {
	DateQuickPicker,
	getTodayIso,
} from "#/components/features/DateQuickPicker";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { TransactionReviewBadge } from "#/components/features/TransactionReviewBadge";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	canRecordSupplyChain,
	formatIndonesianDate,
	formatKg,
	formatRupiah,
	PAYMENT_METHOD_LABELS,
	PAYMENT_STATUS_LABELS,
} from "#/lib/glossary";
import { paymentInputSchema } from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import { createPaymentFn, getSaleDetailFn } from "#/server/functions/sales";
import { calculatePaymentStatus } from "#/server/services/business-validation";

export const Route = createFileRoute("/penjualan/$saleId/pembayaran")({
	loader: async ({ params }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getSaleDetailFn({ data: { saleId: params.saleId } });
	},
	component: RecordPaymentPage,
});

function RecordPaymentPage() {
	const {
		session,
		sale,
		deliveryNote,
		review,
		paymentHold,
		buyerName,
		items,
		payments,
		paidAmount,
		remainingAmount,
	} = Route.useLoaderData();
	const router = useRouter();
	const canAdd = session.activeRole
		? canRecordSupplyChain(session.activeRole)
		: false;

	const requestId = useRef<string | undefined>(undefined);
	const [paidOn, setPaidOn] = useState<string>(getTodayIso());
	const [amount, setAmount] = useState<string>(
		remainingAmount > 0 ? String(remainingAmount) : "0",
	);
	const [method, setMethod] = useState<"transfer" | "tunai">("transfer");
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	const draftAmount = Number(amount) || 0;
	const previewStatus = calculatePaymentStatus(
		paidAmount + draftAmount,
		sale.totalAmount,
	);

	const handleSubmit = async (e?: React.FormEvent) => {
		if (e) e.preventDefault();
		if (saving) return;
		setError(null);

		const parsed = paymentInputSchema.safeParse({
			saleId: sale.id,
			paidOn,
			amount,
			method,
		});

		if (!parsed.success) {
			setError(
				parsed.error.issues[0]?.message ?? "Isian pembayaran belum valid.",
			);
			return;
		}

		setSaving(true);
		try {
			requestId.current ??= globalThis.crypto.randomUUID?.();
			await createPaymentFn({
				data: { ...parsed.data, requestId: requestId.current },
			});
			await router.invalidate();
			setAmount("0");
			requestId.current = undefined;
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal menyimpan pembayaran.",
			);
		} finally {
			setSaving(false);
		}
	};

	return (
		<WorkspaceShell
			title="Pembayaran"
			subtitle={sale.invoiceNo}
			backTo="/penjualan"
			actions={
				deliveryNote &&
				sale.shipmentId && (
					<Link
						className="ui-button ui-button--secondary"
						to="/distribusi/$shipmentId"
						params={{ shipmentId: sale.shipmentId }}
					>
						Surat jalan {deliveryNote}
					</Link>
				)
			}
			footer={
				canAdd && !paymentHold && remainingAmount > 0 ? (
					<button
						type="submit"
						form="payment-record"
						disabled={saving}
						className="ui-button ui-button--primary w-full"
					>
						{saving ? "Menyimpan..." : "Simpan pembayaran"}
					</button>
				) : undefined
			}
		>
			<FormErrorBox message={error} />
			{paymentHold && (
				<p className="ui-alert ui-alert--error">
					{paymentHold} {review?.status === "rejected" && review.note}
				</p>
			)}

			<div className="ui-form-columns">
				<section className="ui-panel ui-form-panel ui-form-side">
					<h2>Ringkasan tagihan</h2>
					<dl className="ui-form-facts grid grid-cols-2 gap-2">
						<div>
							<dt>Total tagihan</dt>
							<dd>{formatRupiah(sale.totalAmount)}</dd>
						</div>
						<div>
							<dt>Sudah dibayar</dt>
							<dd>{formatRupiah(paidAmount)}</dd>
						</div>
						<div className="ui-form-summary col-span-full">
							<dt>Sisa tagihan</dt>
							<dd>{formatRupiah(remainingAmount)}</dd>
						</div>
						<div className="col-span-full">
							<dt>Status pembayaran</dt>
							<dd>{PAYMENT_STATUS_LABELS[sale.paymentStatus]}</dd>
						</div>
					</dl>
					<details className="ui-disclosure ui-form-details">
						<summary>Detail tagihan</summary>
						<dl className="ui-detail-list">
							<div className="ui-detail-row">
								<dt>Pembeli</dt>
								<dd>{buyerName}</dd>
							</div>
							<div className="ui-detail-row">
								<dt>
									{sale.fromShipmentReceipt
										? "Tanggal tagihan"
										: "Tanggal jual"}
								</dt>
								<dd>{formatIndonesianDate(sale.soldOn)}</dd>
							</div>
							<div className="ui-detail-row">
								<dt>Batch</dt>
								<dd>
									{items
										.map((i) => `${i.batchCode} (${formatKg(i.weightKg)})`)
										.join(", ")}
								</dd>
							</div>
							<div className="ui-detail-row">
								<dt>Verifikasi tagihan</dt>
								<dd>
									<TransactionReviewBadge status={review?.status} />
								</dd>
							</div>
						</dl>
					</details>
				</section>

				{canAdd && !paymentHold && remainingAmount > 0 && (
					<form
						id="payment-record"
						onSubmit={handleSubmit}
						className="ui-panel ui-form-panel ui-form-main"
					>
						<h2>Tambah pembayaran</h2>

						<DateQuickPicker
							label="Tanggal bayar"
							value={paidOn}
							onChange={setPaidOn}
						/>

						<div className="ui-field">
							<label htmlFor="nominal">Nominal (Rp)</label>
							<div className="payment-amount">
								<span className="payment-amount-prefix" aria-hidden="true">
									Rp
								</span>
								<input
									id="nominal"
									type="number"
									inputMode="decimal"
									min={0.01}
									step="0.01"
									required
									max={remainingAmount}
									value={amount}
									onChange={(e) => setAmount(e.target.value)}
									className="ui-input w-full"
								/>
							</div>
						</div>

						<fieldset className="min-w-0">
							<legend className="mb-1.5 text-sm font-semibold">
								Metode pembayaran
							</legend>
							<div className="grid grid-cols-2 gap-2">
								{(["transfer", "tunai"] as const).map((option) => (
									<button
										key={option}
										type="button"
										aria-pressed={method === option}
										onClick={() => setMethod(option)}
										className="ui-choice"
									>
										{PAYMENT_METHOD_LABELS[option]}
									</button>
								))}
							</div>
						</fieldset>

						<div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-canvas p-2.5">
							<span className="text-meta text-muted">
								Status otomatis setelah simpan
							</span>
							<span className="text-sm font-semibold text-primary">
								{PAYMENT_STATUS_LABELS[previewStatus]}
							</span>
						</div>

						<p className="text-meta font-normal text-muted">
							Sistem hanya mencatat pembayaran, tidak memprosesnya.
						</p>
					</form>
				)}
			</div>
			{payments.length > 0 && (
				<section className="ui-panel ui-form-panel">
					<h2>Riwayat pembayaran</h2>
					<div className="divide-y divide-border">
						{payments.map((p) => (
							<div
								key={p.id}
								className="py-2 first:pt-0 last:pb-0 flex flex-wrap gap-2 justify-between items-center text-meta"
							>
								<div>
									<p className="font-semibold text-ink">
										{formatIndonesianDate(p.paidOn)}
									</p>
									<p className="text-muted">
										{PAYMENT_METHOD_LABELS[p.method] ?? p.method}
									</p>
									<TransactionReviewBadge status={p.review?.status} />
									{p.review?.status === "rejected" && (
										<p className="text-muted">{p.review.note}</p>
									)}
								</div>
								<span className="text-sm font-semibold text-ink tabular-nums">
									{formatRupiah(p.amount)}
								</span>
							</div>
						))}
					</div>
				</section>
			)}
		</WorkspaceShell>
	);
}
