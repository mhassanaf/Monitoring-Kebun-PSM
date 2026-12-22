import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { Plus, Trash2, Truck } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { z } from "zod";
import {
	DateQuickPicker,
	getTodayIso,
} from "#/components/features/DateQuickPicker";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { FormPanel } from "#/components/features/FormPanel";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { formatKg, formatRupiah } from "#/lib/glossary";
import { calculateLineAmount } from "#/lib/shipment-pricing";
import { shipmentInputSchema } from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import {
	createShipmentFn,
	getShipmentFormOptionsFn,
} from "#/server/functions/inventory";

export const Route = createFileRoute("/distribusi/catat")({
	validateSearch: z.object({
		batchId: z.string().max(100).optional().catch(undefined),
	}),
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return getShipmentFormOptionsFn();
	},
	component: ShipmentFormPage,
});

function newLine(key: number, stockBatchId = "") {
	return {
		key,
		stockBatchId,
		sentKg: "",
		quotedPricePerKg: "",
		fruitCount: "",
	};
}

function ShipmentFormPage() {
	const { groups, buyers } = Route.useLoaderData();
	const { batchId } = Route.useSearch();
	const batches = groups.flatMap((group) => group.batches);
	const initial = batches.find((batch) => batch.id === batchId);
	const backTo = "/distribusi";
	if (!batches.length || !buyers.length) {
		return (
			<WorkspaceShell title="Catat distribusi" backTo={backTo}>
				<div className="ui-empty">
					<Truck className="mb-2 text-primary" size={22} aria-hidden="true" />
					{!batches.length ? (
						<>
							<h2>Belum ada stok siap dikirim</h2>
							<p className="text-sm">
								Stok tersedia setelah penerimaan dan grading dicatat.
							</p>
							<Link
								to="/stok/catat"
								className="ui-button ui-button--primary mt-3"
							>
								Terima kiriman
							</Link>
						</>
					) : (
						<>
							<h2>Belum ada toko tujuan</h2>
							<p className="text-sm">
								Minta supervisor menambahkan toko di Master data.
							</p>
						</>
					)}
				</div>
			</WorkspaceShell>
		);
	}
	return (
		<ShipmentForm
			key={initial?.id ?? "new"}
			groups={groups}
			buyers={buyers}
			initialBatchId={initial?.id}
			backTo={backTo}
		/>
	);
}

type ShipmentOptions = Awaited<ReturnType<typeof getShipmentFormOptionsFn>>;

function ShipmentForm({
	groups,
	buyers,
	initialBatchId,
	backTo,
}: {
	groups: ShipmentOptions["groups"];
	buyers: ShipmentOptions["buyers"];
	initialBatchId?: string;
	backTo: string;
}) {
	const router = useRouter();
	const [buyerId, setBuyerId] = useState("");
	const request = useRef<{ id: string; signature: string } | null>(null);
	const [shippedOn, setShippedOn] = useState(getTodayIso);
	const [lines, setLines] = useState(() => [newLine(0, initialBatchId)]);
	const [sourceQuery, setSourceQuery] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const nextLineKey = useRef(1);
	const focusNextLine = useRef<number | null>(null);
	const available = new Map(
		groups.flatMap((group) => group.batches).map((batch) => [batch.id, batch]),
	);
	const selected = new Set(lines.map((line) => line.stockBatchId));
	const filter = sourceQuery.trim().toLocaleLowerCase("id");

	function updateLine(
		key: number,
		field: Exclude<keyof ReturnType<typeof newLine>, "key">,
		value: string,
	) {
		setLines((current) =>
			current.map((line) => {
				if (line.key !== key) return line;
				return field === "stockBatchId"
					? newLine(key, value)
					: { ...line, [field]: value };
			}),
		);
	}

	const totalKg =
		lines.reduce(
			(sum, line) => sum + Math.round(Number(line.sentKg || 0) * 100),
			0,
		) / 100;

	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (saving) return;
		setError(null);
		const signature = JSON.stringify([buyerId, shippedOn, lines]);
		if (request.current?.signature !== signature)
			request.current = { id: crypto.randomUUID(), signature };
		const result = shipmentInputSchema.safeParse({
			buyerId,
			requestId: request.current.id,
			shippedOn,
			items: lines.map((line) => ({
				stockBatchId: line.stockBatchId,
				sentKg: line.sentKg,
				quotedPricePerKg: Number(line.quotedPricePerKg),
				fruitCount: line.fruitCount || null,
			})),
		});
		if (!result.success) {
			setError(
				result.error.issues[0]?.message ?? "Isian distribusi belum valid.",
			);
			return;
		}
		setSaving(true);
		try {
			const { shipment } = await createShipmentFn({ data: result.data });
			await router.invalidate();
			await router.navigate({
				to: "/distribusi/$shipmentId",
				params: { shipmentId: shipment.id },
			});
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal menyimpan distribusi.",
			);
		} finally {
			setSaving(false);
		}
	}

	return (
		<WorkspaceShell
			title="Catat distribusi"
			subtitle="Gabungkan grade dan batch yang dikirim ke satu toko dalam satu surat jalan."
			backTo={backTo}
			footer={
				<button
					type="submit"
					form="shipment-record"
					disabled={saving}
					className="ui-button ui-button--primary w-full"
				>
					{saving ? "Menyimpan..." : "Simpan distribusi"}
				</button>
			}
		>
			<FormErrorBox message={error} />
			<form id="shipment-record" onSubmit={save} className="ui-form-stack">
				<FormPanel title="Surat jalan" disabled={saving}>
					<p className="text-sm text-muted">
						Nomor surat jalan dibuat otomatis saat disimpan.
					</p>
					<div className="ui-form-grid ui-form-grid--date">
						<label className="ui-field">
							Toko tujuan
							<select
								className="ui-input"
								required
								value={buyerId}
								onChange={(event) => setBuyerId(event.currentTarget.value)}
							>
								<option value="">Pilih toko</option>
								{buyers.map((buyer) => (
									<option key={buyer.id} value={buyer.id}>
										{buyer.name}
									</option>
								))}
							</select>
						</label>
						<DateQuickPicker
							label="Tanggal kirim"
							value={shippedOn}
							onChange={setShippedOn}
						/>
					</div>
				</FormPanel>
				{available.size > 12 && (
					<label className="ui-field">
						Saring pilihan stok
						<input
							className="ui-input"
							type="search"
							placeholder="Kode kiriman, batch, grade, atau gudang"
							value={sourceQuery}
							onChange={(event) => setSourceQuery(event.currentTarget.value)}
						/>
					</label>
				)}
				{lines.map((line, index) => {
					const batch = available.get(line.stockBatchId);
					const options = groups.flatMap((group) => {
						const matches = group.batches.filter(
							(item) =>
								item.id === line.stockBatchId ||
								(!selected.has(item.id) &&
									[group.label, item.code, item.grade, item.warehouse]
										.join(" ")
										.toLocaleLowerCase("id")
										.includes(filter)),
						);
						return matches.length ? [{ ...group, batches: matches }] : [];
					});
					const requireCount = batch?.requireFruitCount ?? false;
					return (
						<div
							key={line.key}
							className={line.key > 0 ? "ui-form-enter" : undefined}
						>
							<FormPanel
								title={"Barang " + (index + 1)}
								disabled={saving}
								actions={
									lines.length > 1 && (
										<button
											type="button"
											className="ui-button ui-button--delete"
											aria-label={"Hapus barang " + (index + 1)}
											onClick={() =>
												setLines((current) =>
													current.filter((item) => item.key !== line.key),
												)
											}
										>
											<Trash2 size={16} aria-hidden="true" /> Hapus barang
										</button>
									)
								}
							>
								<label className="ui-field">
									Kiriman dan grade
									<select
										className="ui-input"
										required
										value={line.stockBatchId}
										ref={(element) => {
											if (element && focusNextLine.current === line.key) {
												focusNextLine.current = null;
												element.focus();
											}
										}}
										onChange={(event) =>
											updateLine(
												line.key,
												"stockBatchId",
												event.currentTarget.value,
											)
										}
									>
										<option value="">
											{options.length
												? "Pilih stok yang dikirim"
												: "Tidak ada stok yang cocok"}
										</option>
										{options.map((group) => (
											<optgroup key={group.id} label={group.label}>
												{group.batches.map((item) => (
													<option key={item.id} value={item.id}>
														{item.grade} · {item.code} · sisa{" "}
														{formatKg(item.remainingKg)}
													</option>
												))}
											</optgroup>
										))}
									</select>
								</label>
								{batch && (
									<p className="text-sm text-muted">
										{batch.warehouse} · Tersedia {formatKg(batch.remainingKg)}
										{requireCount && <> · {batch.remainingFruit} buah</>}
									</p>
								)}
								<div className="ui-form-grid">
									<label className="ui-field">
										Harga surat jalan (Rp/kg)
										<input
											className="ui-input"
											type="number"
											inputMode="decimal"
											min="0.01"
											max="9999999999.99"
											step="0.01"
											required
											value={line.quotedPricePerKg}
											onChange={(event) =>
												updateLine(
													line.key,
													"quotedPricePerKg",
													event.currentTarget.value,
												)
											}
										/>
									</label>
									<label className="ui-field">
										Berat kirim (kg)
										<input
											className="ui-input"
											type="number"
											inputMode="decimal"
											min={0.01}
											max={batch?.remainingKg}
											step="0.01"
											required
											value={line.sentKg}
											onChange={(event) =>
												updateLine(
													line.key,
													"sentKg",
													event.currentTarget.value,
												)
											}
										/>
									</label>
									<label className="ui-field">
										{requireCount ? "Buah dikirim" : "Buah dikirim (opsional)"}
										<input
											className="ui-input"
											type="number"
											inputMode="numeric"
											min={requireCount ? 1 : 0}
											max={batch?.remainingFruit}
											step={1}
											required={requireCount}
											value={line.fruitCount}
											onChange={(event) =>
												updateLine(
													line.key,
													"fruitCount",
													event.currentTarget.value,
												)
											}
										/>
									</label>
								</div>
							</FormPanel>
						</div>
					);
				})}
				<div className="ui-panel flex min-w-0 flex-wrap items-center justify-between gap-2">
					<button
						type="button"
						className="ui-button ui-button--secondary"
						disabled={saving || lines.length >= Math.min(available.size, 100)}
						onClick={() => {
							const key = nextLineKey.current++;
							focusNextLine.current = key;
							setLines((current) => [...current, newLine(key)]);
						}}
					>
						<Plus size={17} aria-hidden="true" /> Tambah grade atau batch
					</button>
					<p className="text-sm text-muted">
						Total berat kirim{" "}
						<strong className="text-ink">{formatKg(totalKg)}</strong>
					</p>
					<p className="text-sm" aria-live="polite">
						Nilai surat jalan:{" "}
						<strong>
							{formatRupiah(
								lines.reduce(
									(sum, line) =>
										sum +
										calculateLineAmount(
											Number(line.sentKg || 0),
											Number(line.quotedPricePerKg || 0),
										),
									0,
								),
							)}
						</strong>
					</p>
				</div>
			</form>
		</WorkspaceShell>
	);
}
