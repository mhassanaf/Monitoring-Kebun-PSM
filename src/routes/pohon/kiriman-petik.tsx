import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { formatIndonesianDate, formatKg } from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import {
	createHarvestDispatchFn,
	getHarvestDispatchesFn,
} from "#/server/functions/harvest-dispatch";

export const Route = createFileRoute("/pohon/kiriman-petik")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		if (
			!session.isAdmin &&
			session.activeRole !== "field_officer" &&
			session.activeRole !== "recording_officer"
		)
			throw redirect({ to: "/pohon" });
		return { ...(await getHarvestDispatchesFn()), session };
	},
	component: HarvestDispatchPage,
});

function HarvestDispatchPage() {
	const { entries, recent } = Route.useLoaderData();
	const router = useRouter();
	const days = [...new Set(entries.map((entry) => entry.date))];
	const [date, setDate] = useState(days[0] ?? "");
	const activeDate = days.includes(date) ? date : days[0];
	const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const entriesOnDate = entries.filter((entry) => entry.date === activeDate);
	const selected = entriesOnDate.filter((entry) => !excluded.has(entry.id));
	const totalCount = selected.reduce((sum, entry) => sum + entry.fruitCount, 0);
	const totalKg =
		selected.reduce((sum, entry) => sum + Math.round(entry.weightKg * 100), 0) /
		100;

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (saving || !selected.length) return;
		setSaving(true);
		setError(null);
		try {
			const saved = await createHarvestDispatchFn({
				data: { phaseIds: selected.map((entry) => entry.id) },
			});
			setCode(saved.code);
			await router.invalidate();
			setExcluded(new Set());
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal membuat kiriman.");
		} finally {
			setSaving(false);
		}
	};

	return (
		<WorkspaceShell
			title="Kiriman petik"
			subtitle="Gabungkan catatan petik beberapa pohon dan blok dalam satu kode untuk gudang."
			backTo="/pohon"
			footer={
				entriesOnDate.length > 0 && (
					<button
						type="submit"
						form="harvest-dispatch"
						disabled={saving || !selected.length}
						className="ui-button ui-button--primary"
					>
						{saving ? "Menyimpan…" : "Buat kode kiriman"}
					</button>
				)
			}
		>
			<FormErrorBox message={error} />
			{code && (
				<output className="ui-panel block">
					<strong className="block text-primary">{code}</strong>
					<span className="mt-1 block text-sm text-muted">
						Cantumkan kode ini pada kiriman untuk dicocokkan oleh gudang.
					</span>
				</output>
			)}
			{days.length ? (
				<form id="harvest-dispatch" className="ui-form-stack" onSubmit={submit}>
					<section className="ui-panel ui-form-panel">
						<label className="ui-field">
							Tanggal petik
							<select
								className="ui-input"
								value={activeDate}
								disabled={saving}
								onChange={(event) => {
									setDate(event.target.value);
									setExcluded(new Set());
								}}
							>
								{days.map((day) => (
									<option value={day} key={day}>
										{formatIndonesianDate(day)}
									</option>
								))}
							</select>
						</label>
						<dl className="grid gap-2 rounded-control bg-canvas p-3 text-sm sm:grid-cols-3">
							<div>
								<dt className="text-muted">Catatan dipilih</dt>
								<dd className="font-semibold">
									{selected.length} dari {entriesOnDate.length}
								</dd>
							</div>
							<div>
								<dt className="text-muted">Jumlah buah</dt>
								<dd className="font-semibold">{totalCount} buah</dd>
							</div>
							<div>
								<dt className="text-muted">Berat total</dt>
								<dd className="font-semibold">{formatKg(totalKg, 2)}</dd>
							</div>
						</dl>
						<p className="text-sm text-muted">
							Semua petikan pada tanggal ini terpilih. Jika berangkat dalam
							beberapa kiriman, pilih catatan yang ikut berangkat sekarang.
						</p>
					</section>
					<details className="ui-disclosure ui-panel" key={activeDate}>
						<summary className="cursor-pointer text-sm font-semibold">
							Pilih catatan petik
						</summary>
						<div className="mt-2 flex flex-wrap gap-2">
							<button
								type="button"
								disabled={saving}
								className="ui-button ui-button--secondary"
								onClick={() => setExcluded(new Set())}
							>
								Pilih semua
							</button>
							<button
								type="button"
								disabled={saving}
								className="ui-button ui-button--secondary"
								onClick={() =>
									setExcluded(new Set(entriesOnDate.map((entry) => entry.id)))
								}
							>
								Kosongkan pilihan
							</button>
						</div>
						<ul className="divide-y divide-border">
							{entriesOnDate.map((entry) => (
								<li key={entry.id}>
									<label className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
										<input
											type="checkbox"
											className="size-4 shrink-0 accent-primary"
											disabled={saving}
											checked={!excluded.has(entry.id)}
											onChange={(event) => {
												const checked = event.target.checked;
												setExcluded((current) => {
													const next = new Set(current);
													if (checked) next.delete(entry.id);
													else next.add(entry.id);
													return next;
												});
											}}
										/>
										<span className="min-w-0 break-words">
											<strong>{entry.treeCode}</strong> · {entry.blockName}
										</span>
										<span className="text-muted">
											{entry.fruitCount} buah · {formatKg(entry.weightKg, 2)}
										</span>
									</label>
								</li>
							))}
						</ul>
					</details>
				</form>
			) : (
				<section className="ui-empty">
					<h2>Belum ada petikan untuk kiriman baru</h2>
					<p className="text-sm">
						Catat jumlah dan berat hasil petik di halaman pohon.
					</p>
				</section>
			)}
			{recent.length > 0 && (
				<section className="ui-panel">
					<h2 className="ui-section-heading">Kiriman terbaru</h2>
					<ul className="divide-y divide-border">
						{recent.map((item) => (
							<li
								key={item.id}
								className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 text-sm last:pb-0"
							>
								<div className="min-w-0">
									<p className="break-words font-semibold">{item.code}</p>
									<p className="text-muted">
										{formatIndonesianDate(item.harvestedOn)} · {item.fruitCount}{" "}
										buah · {formatKg(item.weightKg, 2)}
									</p>
								</div>
								<span
									className={
										"ui-status shrink-0 items-center " +
										(item.received
											? "ui-status--positive"
											: "ui-status--pending")
									}
								>
									{item.received ? "Penerimaan tercatat" : "Menunggu gudang"}
								</span>
							</li>
						))}
					</ul>
				</section>
			)}
		</WorkspaceShell>
	);
}
