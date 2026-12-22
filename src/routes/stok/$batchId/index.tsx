import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	canRecordSupplyChain,
	formatIndonesianDate,
	formatKg,
} from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import {
	getBatchDetailFn,
	recordWarehouseWeighingFn,
} from "#/server/functions/inventory";
import { calculateWeightDifferenceKg } from "#/server/services/business-validation";

export const Route = createFileRoute("/stok/$batchId/")({
	loader: async ({ params }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getBatchDetailFn({ data: { batchId: params.batchId } });
	},
	component: BatchDetailPage,
});

function BatchDetailPage() {
	const {
		session,
		batch,
		intakeCode,
		warehouseName,
		gradeName,
		metrics,
		review,
	} = Route.useLoaderData();
	const router = useRouter();
	const canEdit = session.activeRole
		? canRecordSupplyChain(session.activeRole)
		: false;

	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [weighing, setWeighing] = useState<{
		batchId: string;
		text: string;
		balanceKg: number;
	} | null>(null);
	const [weighingNotice, setWeighingNotice] = useState<{
		batchId: string;
		text: string;
	} | null>(null);
	const draft = weighing?.batchId === batch.id ? weighing : null;
	const weighingBalanceKg = draft?.balanceKg ?? metrics.remainingStockKg;
	const balanceChanged = weighingBalanceKg !== metrics.remainingStockKg;
	const estimatedLoss = draft
		? calculateWeightDifferenceKg(weighingBalanceKg, Number(draft.text))
		: null;
	return (
		<WorkspaceShell
			title={batch.batchCode}
			subtitle={[intakeCode, "Petik " + formatIndonesianDate(batch.harvestedOn)]
				.filter(Boolean)
				.join(" · ")}
			backTo="/stok"
			footer={
				canEdit &&
				review?.status !== "rejected" &&
				!batch.isClosed &&
				metrics.remainingStockKg > 0 ? (
					<Link
						to="/distribusi/catat"
						search={{ batchId: batch.id }}
						className="ui-button ui-button--primary w-full"
					>
						Catat distribusi
					</Link>
				) : undefined
			}
		>
			<FormErrorBox message={error} />
			{review?.status === "rejected" && (
				<div className="ui-alert ui-alert--error">
					<p>
						<strong>Ditolak</strong> · {review.note}. Distribusi baru untuk
						batch ini ditahan sampai verifikasi selesai.
					</p>
				</div>
			)}

			<section className="ui-panel batch-overview">
				<div className="batch-stat">
					<span className="text-base font-semibold text-ink">Stok</span>
					<span className="text-meta font-normal text-muted mt-0.5 leading-relaxed">
						{batch.fruitCount} buah ({formatKg(batch.weightKg)}) ·{" "}
						{warehouseName} · {gradeName} · Sisa{" "}
						{batch.intakeLoss && <>{metrics.remainingFruitCount} buah · </>}
						{formatKg(metrics.remainingStockKg, 2)}
					</span>
				</div>

				<div className="batch-stat">
					<span className="text-base font-semibold text-ink">Distribusi</span>
					<span className="text-meta font-normal text-muted mt-0.5 leading-relaxed">
						{metrics.sentKg > 0
							? `Dikirim ${formatKg(metrics.sentKg, 2)} · Diterima ${formatKg(metrics.receivedKg, 2)}`
							: "Belum dikirim"}
					</span>
				</div>

				<div className="batch-stat">
					<span className="text-base font-semibold text-ink">Status batch</span>
					<span className="text-meta font-normal text-muted mt-0.5 leading-relaxed">
						{batch.isClosed
							? "Selesai"
							: metrics.remainingStockKg > 0
								? "Stok masih tersedia"
								: "Distribusi belum selesai"}
					</span>
				</div>

				<div className="batch-stat">
					<span className="text-base font-semibold text-ink">Surat jalan</span>
					<Link
						to="/distribusi"
						search={{ batchId: batch.id }}
						className="text-sm font-semibold text-primary underline"
					>
						Lihat distribusi batch
					</Link>
				</div>
			</section>

			{canEdit && !batch.isClosed && metrics.remainingStockKg > 0 && (
				<details className="ui-disclosure entry-panel">
					<summary>Catat timbang ulang di gudang</summary>
					<form
						className="ui-form-fields mt-2.5"
						onSubmit={async (event) => {
							event.preventDefault();
							if (
								busy ||
								!draft ||
								balanceChanged ||
								estimatedLoss == null ||
								estimatedLoss <= 0
							)
								return;
							const form = event.currentTarget;
							const fields = new FormData(form);
							setBusy(true);
							setError(null);
							setWeighingNotice(null);
							try {
								const result = await recordWarehouseWeighingFn({
									data: {
										batchId: batch.id,
										expectedRemainingKg: draft.balanceKg,
										weighedKg: Number(draft.text),
										fruitCount: Number(fields.get("count")),
										reason: String(fields.get("reason") ?? ""),
									},
								});
								setWeighing(null);
								if (result.status === "stock_changed") {
									setError(
										"Saldo gudang berubah menjadi " +
											formatKg(result.remainingKg, 2) +
											". Timbang ulang stok sebelum mencatat susut.",
									);
								} else {
									form.reset();
									setWeighingNotice({
										batchId: batch.id,
										text:
											"Susut penyimpanan " +
											formatKg(result.weightKg, 2) +
											" tercatat.",
									});
								}
								await router.invalidate();
							} catch (err) {
								setError(
									err instanceof Error
										? err.message
										: "Gagal mencatat timbang ulang.",
								);
							} finally {
								setBusy(false);
							}
						}}
					>
						<p className="text-sm text-muted">
							Timbang seluruh stok batch yang masih ada di gudang.
						</p>
						<label>
							Berat hasil timbang ulang (kg)
							<input
								name="weighedKg"
								required
								type="number"
								inputMode="decimal"
								min="0"
								max={weighingBalanceKg}
								step="0.01"
								disabled={busy}
								value={draft?.text ?? ""}
								onChange={(event) => {
									const value = event.currentTarget.value;
									setWeighingNotice(null);
									setWeighing(
										value
											? {
													batchId: batch.id,
													text: value,
													balanceKg: weighingBalanceKg,
												}
											: null,
									);
								}}
							/>
						</label>
						<dl
							className="grid grid-cols-2 gap-3 rounded-control bg-canvas p-3 text-sm tabular-nums"
							aria-live="polite"
						>
							<div>
								<dt className="text-muted">Saldo gudang</dt>
								<dd className="font-semibold">
									{formatKg(metrics.remainingStockKg, 2)}
								</dd>
							</div>
							<div>
								<dt className="text-muted">Perkiraan susut</dt>
								<dd className="font-semibold">
									{balanceChanged || estimatedLoss == null || estimatedLoss < 0
										? "—"
										: formatKg(estimatedLoss, 2)}
								</dd>
							</div>
						</dl>
						{balanceChanged && (
							<p className="text-sm text-muted">
								Saldo gudang berubah. Kosongkan angka ini, lalu masukkan hasil
								timbang ulang terbaru.
							</p>
						)}
						{!balanceChanged && estimatedLoss === 0 && (
							<p className="text-sm text-muted">
								Berat timbang ulang sesuai dengan saldo gudang.
							</p>
						)}
						{!balanceChanged && estimatedLoss != null && estimatedLoss < 0 && (
							<p className="text-sm text-muted">
								Berat hasil timbang ulang melebihi saldo gudang. Periksa hasil
								timbang dan transaksi batch.
							</p>
						)}
						<details className="ui-disclosure">
							<summary className="text-sm">
								Jumlah buah dan catatan (opsional)
							</summary>
							<div className="ui-form-grid">
								<label>
									Jumlah buah susut
									<input
										name="count"
										type="number"
										inputMode="numeric"
										min="0"
										step="1"
										defaultValue="0"
										disabled={busy}
									/>
								</label>
								<label>
									Penyebab
									<input name="reason" maxLength={250} disabled={busy} />
								</label>
							</div>
						</details>
						<button
							className="ui-button ui-button--primary justify-self-start"
							disabled={
								busy ||
								balanceChanged ||
								estimatedLoss == null ||
								estimatedLoss <= 0
							}
							type="submit"
						>
							Simpan timbang ulang
						</button>
					</form>
				</details>
			)}
			{weighingNotice?.batchId === batch.id && (
				<output className="text-sm font-semibold text-primary-dark">
					{weighingNotice.text}
				</output>
			)}
			{(batch.losses ?? []).map((loss) => (
				<p key={loss.recordedAt}>
					{loss.shipmentId ? "Susut di toko" : "Susut di gudang"} ·{" "}
					{loss.fruitCount} buah · {formatKg(loss.weightKg, 2)} · {loss.reason}
					{loss.weighing && (
						<span className="block text-sm text-muted">
							Timbang ulang {formatKg(loss.weighing.beforeKg, 2)} →{" "}
							{formatKg(loss.weighing.weighedKg, 2)}
						</span>
					)}
				</p>
			))}
		</WorkspaceShell>
	);
}
