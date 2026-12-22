import { createFileRoute, redirect } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import { type CSSProperties, type FormEvent, useState } from "react";
import { z } from "zod";
import { FormPanel } from "#/components/features/FormPanel";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { getSessionFn } from "#/server/functions/auth";
import { getLabelDataFn } from "#/server/functions/farm-management";

export const Route = createFileRoute("/kelola/label")({
	validateSearch: z.object({
		blockId: z.string().default("all"),
		page: z.coerce.number().int().positive().catch(1).default(1),
		pageSize: z.coerce.number().int().min(1).max(24).catch(24).default(24),
		limit: z.coerce.number().int().positive().optional().catch(undefined),
		codeFrom: z.string().trim().max(80).catch("").default(""),
		codeTo: z.string().trim().max(80).catch("").default(""),
	}),
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return getLabelDataFn({ data: deps });
	},
	component: PrintTreeLabelsPage,
});

type TreeLabel = Awaited<ReturnType<typeof getLabelDataFn>>["labels"][number];

// Allow space for the cutting border, QR quiet zone, and two lines of text.
function printGrid(labelCount: number, widthMm: number, heightMm: number) {
	let columns = 1;
	let bestSize = 0;
	for (let candidate = 1; candidate <= labelCount; candidate++) {
		const rows = Math.ceil(labelCount / candidate);
		const qrWidth = (widthMm - 3 * (candidate - 1)) / candidate - 4;
		const qrHeight = (heightMm - 3 * (rows - 1)) / rows - 15;
		const qrSize = Math.min(qrWidth, qrHeight);
		if (qrSize > bestSize) {
			columns = candidate;
			bestSize = qrSize;
		}
	}
	return { columns, rows: Math.max(1, Math.ceil(labelCount / columns)) };
}

function PrintTreeLabelsPage() {
	const search = Route.useSearch();
	const { blocks, labels, page, pages, total } = Route.useLoaderData();
	const navigate = Route.useNavigate();
	const [picked, setPicked] = useState<Map<string, TreeLabel> | null>(null);
	const [error, setError] = useState("");
	const [loadingAll, setLoadingAll] = useState(false);
	const selected = picked ?? new Map(labels.map((label) => [label.id, label]));
	const printLabels = Array.from(selected.values()).sort((a, b) =>
		a.code.localeCompare(b.code, "id", { numeric: true, sensitivity: "base" }),
	);
	const printPages = Array.from(
		{ length: Math.ceil(printLabels.length / search.pageSize) },
		(_, index) =>
			printLabels.slice(index * search.pageSize, (index + 1) * search.pageSize),
	);
	const labelsPerSheet = Math.min(search.pageSize, printLabels.length);
	const portrait = printGrid(labelsPerSheet, 190, 246);
	const landscape = printGrid(labelsPerSheet, 275, 166);
	const printLayout = {
		"--qr-portrait-columns": portrait.columns,
		"--qr-portrait-rows": portrait.rows,
		"--qr-landscape-columns": landscape.columns,
		"--qr-landscape-rows": landscape.rows,
	} as CSSProperties;
	const pageSelected =
		labels.length > 0 && labels.every((label) => selected.has(label.id));

	function applyFilters(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		const codeFrom = String(fields.get("codeFrom")).trim();
		const codeTo = String(fields.get("codeTo")).trim();
		if (
			codeFrom &&
			codeTo &&
			codeFrom.localeCompare(codeTo, "id", {
				numeric: true,
				sensitivity: "base",
			}) > 0
		) {
			setError("Kode awal harus berada sebelum atau sama dengan kode akhir.");
			return;
		}
		setError("");
		const blockId = String(fields.get("blockId"));
		const limit = Number(fields.get("limit")) || undefined;
		if (
			blockId !== search.blockId ||
			limit !== search.limit ||
			codeFrom !== search.codeFrom ||
			codeTo !== search.codeTo
		)
			setPicked(null);
		void navigate({
			search: {
				blockId,
				codeFrom,
				codeTo,
				limit,
				page: 1,
				pageSize: Number(fields.get("pageSize")),
			},
		});
	}

	async function selectAllResults() {
		setLoadingAll(true);
		setError("");
		try {
			const all = new Map(labels.map((label) => [label.id, label]));
			for (let first = 1; first <= pages; first += 4) {
				const batch = Array.from(
					{ length: Math.min(4, pages - first + 1) },
					(_, index) => first + index,
				).filter((otherPage) => otherPage !== page);
				const results = await Promise.all(
					batch.map((otherPage) =>
						getLabelDataFn({ data: { ...search, page: otherPage } }),
					),
				);
				for (const result of results)
					for (const label of result.labels) all.set(label.id, label);
			}
			setPicked(all);
		} catch {
			setError("Pilihan belum berhasil dimuat. Coba lagi.");
		} finally {
			setLoadingAll(false);
		}
	}

	function toggleLabels(group: TreeLabel[], checked: boolean) {
		const next = new Map(selected);
		for (const label of group) {
			if (checked) next.set(label.id, label);
			else next.delete(label.id);
		}
		setPicked(next);
	}

	return (
		<WorkspaceShell
			title="Cetak label pohon"
			backTo="/kelola/kebun"
			printHeading={false}
			actions={
				<button
					className="ui-button ui-button--primary"
					type="button"
					disabled={loadingAll || !printLabels.length}
					onClick={() => window.print()}
				>
					<Printer size={18} aria-hidden="true" /> Cetak / Simpan PDF
				</button>
			}
		>
			<div className="no-print grid gap-4">
				<form onSubmit={applyFilters}>
					<FormPanel title="Atur label">
						<div className="qr-filter-grid">
							<label className="ui-field">
								Blok
								<select
									className="ui-input"
									name="blockId"
									defaultValue={search.blockId}
								>
									<option value="all">Semua blok</option>
									{blocks.map((block) => (
										<option key={block.id} value={block.id}>
											{block.name}
										</option>
									))}
								</select>
							</label>
							<label className="ui-field">
								Label per halaman
								<input
									className="ui-input"
									name="pageSize"
									type="number"
									inputMode="numeric"
									min={1}
									max={24}
									step={1}
									required
									defaultValue={search.pageSize}
								/>
							</label>
						</div>
						<details
							className="ui-disclosure qr-optional-filters"
							open={Boolean(search.codeFrom || search.codeTo || search.limit)}
						>
							<summary>Rentang dan jumlah</summary>
							<div className="qr-filter-grid">
								<label className="ui-field">
									Kode awal
									<input
										className="ui-input"
										name="codeFrom"
										maxLength={80}
										defaultValue={search.codeFrom}
										placeholder="Contoh ARJ-B01-001"
									/>
								</label>
								<label className="ui-field">
									Kode akhir
									<input
										className="ui-input"
										name="codeTo"
										maxLength={80}
										defaultValue={search.codeTo}
										placeholder="Contoh ARJ-B01-020"
									/>
								</label>
								<label className="ui-field">
									Batas jumlah label
									<input
										className="ui-input"
										name="limit"
										type="number"
										inputMode="numeric"
										min={1}
										step={1}
										defaultValue={search.limit}
										placeholder="Semua yang cocok"
									/>
								</label>
							</div>
						</details>
						{error && (
							<p role="alert" className="text-sm font-semibold text-red-700">
								{error}
							</p>
						)}
						<button
							type="submit"
							className="ui-button ui-button--secondary justify-self-start"
							disabled={loadingAll}
						>
							Terapkan
						</button>
					</FormPanel>
				</form>
				<section className="ui-panel ui-form-panel" aria-label="Pilihan label">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div>
							<h2 className="font-semibold">Pilih label yang dicetak</h2>
							<p className="text-sm text-muted" aria-live="polite">
								{printLabels.length} dipilih dari {total} label
								{printPages.length > 0 && (
									<> · {printPages.length} halaman cetak</>
								)}
							</p>
						</div>
						{labels.length > 0 && (
							<div className="flex flex-wrap gap-2">
								{pages > 1 && (
									<button
										type="button"
										disabled={loadingAll || printLabels.length === total}
										className="ui-button ui-button--secondary"
										onClick={() => void selectAllResults()}
									>
										{loadingAll ? "Memuat label…" : "Pilih semua hasil"}
									</button>
								)}
								<button
									disabled={loadingAll}
									type="button"
									className="ui-button ui-button--secondary"
									onClick={() => toggleLabels(labels, !pageSelected)}
								>
									{pageSelected
										? "Batal pilih halaman ini"
										: "Pilih halaman ini"}
								</button>
							</div>
						)}
					</div>
					{total === 0 && (
						<p className="text-sm text-muted">
							Tidak ada pohon pada pilihan ini.
						</p>
					)}
					{pages > 1 && picked == null && (
						<p className="text-sm text-muted">
							Pratinjau memilih halaman aktif. Gunakan centang untuk menyimpan
							pilihan manual saat berpindah halaman.
						</p>
					)}
					<div className="qr-preview-grid">
						{labels.map((label) => (
							<label
								key={label.id}
								className="qr-preview-card"
								data-selected={selected.has(label.id)}
							>
								<input
									type="checkbox"
									disabled={loadingAll}
									checked={selected.has(label.id)}
									onChange={(event) =>
										toggleLabels([label], event.currentTarget.checked)
									}
								/>
								<img src={label.qrDataUrl} alt="" width={104} height={104} />
								<span>
									<strong>{label.code}</strong>
									<small>{label.blockName}</small>
								</span>
							</label>
						))}
					</div>
					{pages > 1 && (
						<nav
							className="flex flex-wrap items-center justify-between gap-2"
							aria-label="Halaman pratinjau label"
						>
							<button
								className="ui-button ui-button--secondary"
								type="button"
								disabled={loadingAll || page <= 1}
								onClick={() =>
									void navigate({ search: { ...search, page: page - 1 } })
								}
							>
								Sebelumnya
							</button>
							<span className="text-sm text-muted">
								Halaman {page} dari {pages}
							</span>
							<button
								className="ui-button ui-button--secondary"
								type="button"
								disabled={loadingAll || page >= pages}
								onClick={() =>
									void navigate({ search: { ...search, page: page + 1 } })
								}
							>
								Berikutnya
							</button>
						</nav>
					)}
				</section>
			</div>
			<div className="qr-print-output" style={printLayout} aria-hidden="true">
				{printPages.map((sheet) => (
					<div key={sheet[0]?.id} className="qr-print-sheet">
						{sheet.map((label) => (
							<div className="qr-print-label" key={label.id}>
								<img src={label.qrDataUrl} alt="" />
								<strong>{label.code}</strong>
								<span>
									{label.farmName} · {label.blockName}
								</span>
							</div>
						))}
					</div>
				))}
			</div>
		</WorkspaceShell>
	);
}
