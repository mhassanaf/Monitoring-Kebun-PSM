import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { FormPanel } from "#/components/features/FormPanel";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { formatIndonesianDate, formatKg } from "#/lib/glossary";
import { harvestReceiptInputSchema } from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import {
	getStockFormOptionsFn,
	receiveHarvestDispatchFn,
} from "#/server/functions/inventory";

export const Route = createFileRoute("/stok/catat")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return { ...(await getStockFormOptionsFn()), session };
	},
	component: RecordStockPage,
});

type GradeDraft = { key: number; gradeId: string; count: string; kg: string };

function RecordStockPage() {
	const { lots, warehouses, grades, recentReceipts } = Route.useLoaderData();
	const router = useRouter();
	const nextKey = useRef(0);
	const focusGrade = useRef<number | null>(null);
	const [lotId, setLotId] = useState("");
	const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
	const [count, setCount] = useState("");
	const [kg, setKg] = useState("");
	const [lines, setLines] = useState<GradeDraft[]>([]);
	const [allRejected, setAllRejected] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [receipt, setReceipt] = useState<{
		code: string;
		batchCount: number;
	} | null>(null);
	const [saving, setSaving] = useState(false);
	const lot = lots.find((entry) => entry.id === lotId);
	const gradeOptions = grades.filter(
		(grade) => grade.commodity === lot?.commodity,
	);
	const gradedCount = lines.reduce((sum, line) => sum + Number(line.count), 0);
	const gradedKg =
		lines.reduce((sum, line) => sum + Math.round(Number(line.kg) * 100), 0) /
		100;
	const actualEntered = count !== "" && kg !== "";
	const exceedsDispatch =
		lot && (Number(count) > lot.fruitCount || Number(kg) > lot.weightKg);
	const exceedsArrival =
		actualEntered && (gradedCount > Number(count) || gradedKg > Number(kg));

	const selectLot = (id: string) => {
		setLotId(id);
		setCount("");
		setKg("");
		setLines([]);
		setAllRejected(false);
		setError(null);
		setReceipt(null);
	};
	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!lot || !actualEntered || saving) return;
		setError(null);
		const parsed = harvestReceiptInputSchema.safeParse({
			lotId,
			warehouseId,
			fruitCount: Number(count),
			weightKg: Number(kg),
			confirmAllRejected: allRejected,
			grades: lines.map((line) => ({
				gradeId: line.gradeId,
				fruitCount: Number(line.count),
				weightKg: Number(line.kg),
			})),
		});
		if (!parsed.success) {
			setError(
				parsed.error.issues[0]?.message ?? "Isian penerimaan belum valid.",
			);
			return;
		}
		setSaving(true);
		try {
			const saved = await receiveHarvestDispatchFn({ data: parsed.data });
			selectLot("");
			setReceipt(saved);
			await router.invalidate();
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal menyimpan penerimaan.",
			);
		} finally {
			setSaving(false);
		}
	};

	return (
		<WorkspaceShell
			title="Penerimaan gudang"
			subtitle="Cocokkan kode kiriman dan catat hasil sortir dalam satu formulir."
			backTo="/stok"
			footer={
				lot && (
					<button
						type="submit"
						form="stock-intake"
						disabled={
							saving ||
							!actualEntered ||
							!warehouseId ||
							exceedsDispatch ||
							exceedsArrival ||
							(Number(count) > 0 && !lines.length && !allRejected)
						}
						className="ui-button ui-button--primary"
					>
						{saving ? "Menyimpan…" : "Simpan penerimaan"}
					</button>
				)
			}
		>
			<FormErrorBox message={error} />
			{receipt && (
				<output className="ui-panel block text-sm font-semibold text-primary">
					{receipt.code} tersimpan.{" "}
					{receipt.batchCount
						? `${receipt.batchCount} batch grade masuk stok.`
						: "Tidak ada buah yang masuk stok."}
				</output>
			)}
			{lots.length === 0 ? (
				<section className="ui-empty">
					<h2>Belum ada kiriman yang menunggu</h2>
					<p className="text-sm">
						Kiriman muncul setelah petugas kebun membuat kode kiriman.
					</p>
					<Link to="/stok" className="ui-button ui-button--secondary mt-4">
						Lihat stok gudang
					</Link>
				</section>
			) : (
				<form
					id="stock-intake"
					onSubmit={handleSubmit}
					className="ui-form-stack"
				>
					<section className="ui-panel ui-form-panel">
						<h2 className="font-semibold">Kiriman yang diterima</h2>
						<div className="ui-form-grid">
							<label className="ui-field">
								Kode kiriman
								<select
									className="ui-input"
									required
									value={lotId}
									disabled={saving}
									onChange={(event) => selectLot(event.target.value)}
								>
									<option value="">Pilih kode pada kiriman</option>
									{lots.map((entry) => (
										<option key={entry.id} value={entry.id}>
											{entry.code} · {entry.commodity}
										</option>
									))}
								</select>
							</label>
							<label className="ui-field">
								Gudang penerima
								<select
									className="ui-input"
									required
									value={warehouseId}
									disabled={saving}
									onChange={(event) => setWarehouseId(event.target.value)}
								>
									<option value="">Pilih gudang</option>
									{warehouses.map((warehouse) => (
										<option key={warehouse.id} value={warehouse.id}>
											{warehouse.name}
										</option>
									))}
								</select>
							</label>
						</div>
						{lot && (
							<p className="rounded-control bg-canvas p-2.5 text-sm">
								<strong>Total kiriman</strong> · {lot.fruitCount} buah ·{" "}
								{formatKg(lot.weightKg, 2)} ·{" "}
								{formatIndonesianDate(lot.harvestedOn)}
							</p>
						)}
					</section>
					{lot && (
						<>
							<FormPanel
								title="Jumlah yang tiba sebelum sortir"
								disabled={saving}
							>
								<div className="ui-form-grid ui-form-grid--quantities">
									<label className="ui-field">
										Jumlah buah tiba
										<input
											className="ui-input"
											type="number"
											inputMode="numeric"
											min={0}
											required
											value={count}
											onChange={(event) => setCount(event.target.value)}
										/>
									</label>
									<label className="ui-field">
										Berat tiba (kg)
										<input
											className="ui-input"
											type="number"
											inputMode="decimal"
											min={0}
											step="0.01"
											required
											value={kg}
											onChange={(event) => setKg(event.target.value)}
										/>
									</label>
								</div>
								<button
									type="button"
									className="ui-button ui-button--secondary justify-self-start"
									onClick={() => {
										setCount(String(lot.fruitCount));
										setKg(String(lot.weightKg));
									}}
								>
									Isi sesuai total kiriman
								</button>
							</FormPanel>
							<section
								className="ui-panel ui-form-panel"
								aria-labelledby="grades-heading"
							>
								<h2 className="font-semibold" id="grades-heading">
									Hasil sortir per grade
								</h2>
								<p className="text-sm text-muted">
									Masukkan semua grade yang masuk stok. Buah yang tidak lolos
									dihitung sebagai susut sortasi.
								</p>
								{!gradeOptions.length && (
									<p className="text-sm text-muted">
										Grade komoditas ini belum tersedia di Master data.
									</p>
								)}
								{lines.map((line, index) => {
									const update = (values: Partial<GradeDraft>) =>
										setLines((current) =>
											current.map((entry) =>
												entry.key === line.key
													? { ...entry, ...values }
													: entry,
											),
										);
									return (
										<div key={line.key} className="ui-form-enter">
											<FormPanel
												title={`Grade ${index + 1}`}
												disabled={saving}
												compact
												actions={
													<button
														className="ui-button ui-button--delete"
														type="button"
														aria-label={`Hapus grade ${index + 1}`}
														onClick={() =>
															setLines((current) =>
																current.filter(
																	(entry) => entry.key !== line.key,
																),
															)
														}
													>
														<Trash2 size={16} aria-hidden="true" /> Hapus grade
													</button>
												}
											>
												<div className="ui-form-grid">
													<label className="ui-field">
														Grade
														<select
															className="ui-input"
															required
															value={line.gradeId}
															ref={(element) => {
																if (
																	element &&
																	focusGrade.current === line.key
																) {
																	focusGrade.current = null;
																	element.focus();
																}
															}}
															onChange={(event) =>
																update({ gradeId: event.target.value })
															}
														>
															{gradeOptions
																.filter(
																	(grade) =>
																		grade.id === line.gradeId ||
																		!lines.some(
																			(other) => other.gradeId === grade.id,
																		),
																)
																.map((grade) => (
																	<option value={grade.id} key={grade.id}>
																		{grade.name}
																		{grade.sizeSpec && <> · {grade.sizeSpec}</>}
																	</option>
																))}
														</select>
													</label>

													<label className="ui-field">
														Jumlah buah lolos
														<input
															className="ui-input"
															type="number"
															inputMode="numeric"
															min={1}
															required
															value={line.count}
															onChange={(event) =>
																update({ count: event.target.value })
															}
														/>
													</label>
													<label className="ui-field">
														Berat lolos (kg)
														<input
															className="ui-input"
															type="number"
															inputMode="decimal"
															min={0.01}
															step="0.01"
															required
															value={line.kg}
															onChange={(event) =>
																update({ kg: event.target.value })
															}
														/>
													</label>
												</div>
											</FormPanel>
										</div>
									);
								})}
								{gradeOptions.length > lines.length && (
									<button
										className="ui-button ui-button--secondary justify-self-start"
										type="button"
										disabled={saving}
										onClick={() => {
											const next = gradeOptions.find(
												(grade) =>
													!lines.some((line) => line.gradeId === grade.id),
											);
											if (next) {
												const key = nextKey.current++;
												focusGrade.current = key;
												setLines([
													...lines,
													{
														key,
														gradeId: next.id,
														count: "",
														kg: "",
													},
												]);
												setAllRejected(false);
											}
										}}
									>
										<Plus size={17} aria-hidden="true" /> Tambah grade
									</button>
								)}
								{Number(count) > 0 && lines.length === 0 && (
									<label className="flex min-h-11 items-center gap-3 text-sm">
										<input
											type="checkbox"
											className="size-4 shrink-0 accent-primary"
											checked={allRejected}
											disabled={saving}
											onChange={(event) => setAllRejected(event.target.checked)}
										/>
										Semua buah tidak lolos sortir
									</label>
								)}
							</section>
							{actualEntered && (
								<section
									className="ui-panel ui-form-panel"
									aria-labelledby="receipt-summary-heading"
								>
									<h2 className="font-semibold" id="receipt-summary-heading">
										Ringkasan penerimaan
									</h2>
									{exceedsDispatch ? (
										<p className="text-sm text-error">
											Jumlah atau berat tiba melebihi total kiriman.
										</p>
									) : exceedsArrival ? (
										<p className="text-sm text-error">
											Total hasil sortir melebihi jumlah atau berat yang tiba.
										</p>
									) : (
										<dl className="ui-form-grid ui-form-facts">
											<div>
												<dt>Susut perjalanan</dt>
												<dd className="font-semibold">
													{lot.fruitCount - Number(count)} buah ·{" "}
													{formatKg(lot.weightKg - Number(kg), 2)}
												</dd>
											</div>
											<div>
												<dt>Susut sortasi</dt>
												<dd className="font-semibold">
													{Number(count) - gradedCount} buah ·{" "}
													{formatKg(Number(kg) - gradedKg, 2)}
												</dd>
											</div>
											<div>
												<dt>Masuk stok</dt>
												<dd className="font-semibold">
													{gradedCount} buah · {formatKg(gradedKg, 2)}
												</dd>
											</div>
										</dl>
									)}
								</section>
							)}
						</>
					)}
				</form>
			)}
			{recentReceipts.length > 0 && (
				<details className="ui-disclosure entry-panel">
					<summary className="cursor-pointer text-sm">
						Penerimaan terbaru
					</summary>
					<ul className="divide-y divide-border">
						{recentReceipts.map((item) => (
							<li className="grid gap-1 py-2 text-sm" key={item.code}>
								<strong>
									{item.code} · {formatIndonesianDate(item.receivedAt)}
								</strong>
								<span className="text-muted">
									Tiba {item.fruitCount} buah · {formatKg(item.weightKg, 2)}.
									Masuk stok {item.gradedFruitCount} buah ·{" "}
									{formatKg(item.gradedWeightKg, 2)}.
								</span>
							</li>
						))}
					</ul>
				</details>
			)}
		</WorkspaceShell>
	);
}
