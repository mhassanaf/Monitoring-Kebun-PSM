import { useState } from "react";
import {
	formatIndonesianDate,
	formatIndonesianNumber,
	formatKg,
} from "#/lib/glossary";
import type {
	BatchSourceLoss,
	LossReport,
	MeasurementLoss,
} from "#/server/services/loss-report";
import { DataCard, DataTable } from "./DataTable";

export type LossView = "total" | "tree" | "intake" | "delivery" | "batch";
type DetailView = Exclude<LossView, "total">;
type DetailRow = {
	id: string;
	code: string;
	subtitle: string;
	values: string[];
	rate: string | null;
	source?: BatchSourceLoss | null;
};

const labels = {
	tree: {
		title: "Susut per pohon",
		note: "Susut pentil → petik dihitung dari siklus yang sudah ditandai petikan terakhir. Susut setelah petik tercatat pada kiriman atau batch karena buah dari beberapa pohon dapat digabung.",
		columns: ["Buah dipetik", "Pentil dihitung", "Susut buah"],
	},
	intake: {
		title: "Susut kiriman kebun ke gudang",
		note: "Susut perjalanan dihitung dari selisih kiriman dan penerimaan sebelum sortir. Susut sortir dihitung terpisah dari hasil grading.",
		columns: ["Dikirim", "Tiba di gudang", "Susut perjalanan", "Susut sortir"],
	},
	delivery: {
		title: "Susut pengiriman ke toko",
		note: "Setiap surat jalan menjumlahkan seluruh grade dalam pengiriman. Periode memilih surat jalan yang memuat batch dari periode petik tersebut.",
		columns: ["Dikirim", "Diterima toko", "Susut perjalanan"],
	},
	batch: {
		title: "Susut per batch",
		note: "Persentase dihitung dari total susut berat dibagi berat stok awal setelah grading.",
		columns: [
			"Stok awal",
			"Susut penyimpanan",
			"Susut pengiriman",
			"Total susut",
		],
	},
} satisfies Record<
	DetailView,
	{ title: string; note: string; columns: string[] }
>;

const fruit = (n: number | null) =>
	n == null ? "—" : formatIndonesianNumber(n, 0) + " buah";
const kg = (n: number | null) => (n == null ? "—" : formatKg(n, 2));
const percent = (n: number | null) =>
	n == null ? null : formatIndonesianNumber(n, 2) + "%";
const quantity = (count: number | null, weight: number | null) =>
	[count != null && fruit(count), weight != null && kg(weight)]
		.filter(Boolean)
		.join(" · ") || "—";
const transportation = (counts: MeasurementLoss, weight: MeasurementLoss) => [
	quantity(counts.start, weight.start),
	quantity(counts.end, weight.end),
	quantity(counts.lost, weight.lost),
];

function detailRows(report: LossReport, view: DetailView): DetailRow[] {
	switch (view) {
		case "tree":
			return report.treeRows.map((row) => ({
				id: row.id,
				code: row.code,
				subtitle: row.closedCycles
					? row.closedCycles + " siklus lengkap"
					: "Menunggu siklus lengkap",
				values: [
					fruit(row.picked),
					fruit(row.fruits.start),
					fruit(row.fruits.lost),
				],
				rate: percent(row.fruits.percent),
			}));
		case "intake":
			return report.intakeRows.map((row) => ({
				id: row.id,
				code: row.code,
				subtitle:
					formatIndonesianDate(row.date) +
					(row.weight.end == null ? " · Menunggu penerimaan" : ""),
				values: [
					...transportation(row.fruits, row.weight),
					quantity(row.sortFruit, row.sortKg),
				],
				rate: percent(row.weight.percent),
			}));
		case "delivery":
			return report.deliveryRows.map((row) => ({
				id: row.id,
				code: row.code,
				subtitle:
					row.buyer +
					" · " +
					formatIndonesianDate(row.date) +
					(row.pending ? " · Penerimaan belum lengkap" : ""),
				values: transportation(row.fruits, row.weight),
				rate: percent(row.weight.percent),
			}));
		case "batch":
			return report.batchRows
				.slice()
				.sort(
					(a, b) =>
						b.harvestedOn.localeCompare(a.harvestedOn) ||
						a.batchCode.localeCompare(b.batchCode),
				)
				.map((row) => ({
					id: row.batchId,
					code: row.batchCode,
					source: row.sourceDispatch,
					subtitle: [
						formatIndonesianDate(row.harvestedOn),
						row.isClosed ? "Selesai" : "Berjalan",
						row.pendingReceipts
							? row.pendingReceipts + " kiriman belum diterima"
							: "",
					]
						.filter(Boolean)
						.join(" · "),
					values: [
						quantity(row.batchFruits.start, row.initialStockKg),
						kg(row.warehouseLossKg),
						kg(row.deliveryLossKg),
						quantity(row.batchFruits.lost, row.batchLossKg),
					],
					rate: percent(row.batchLossPercent),
				}));
	}
}

function BatchSourceLink({ source }: { source: BatchSourceLoss | null }) {
	return source ? (
		<a
			className="mt-1 block text-meta text-primary underline underline-offset-2"
			href={`#susut-asal-${source.id}`}
		>
			<span className="sr-only">Susut pentil kiriman </span>
			{source.code}
		</a>
	) : (
		<span className="block text-meta text-muted">
			Kiriman asal belum tertaut
		</span>
	);
}

function BatchSourceDetails({ sources }: { sources: BatchSourceLoss[] }) {
	return (
		<section className="grid gap-3" aria-labelledby="batch-source-loss">
			<div className="grid gap-1">
				<h3 id="batch-source-loss" className="font-semibold">
					Susut pentil kiriman asal
				</h3>
				<p className="text-sm text-muted">
					Batch dari kiriman yang sama berbagi satu rincian susut pentil dalam
					satuan buah.
				</p>
			</div>
			{sources.length ? (
				sources.map((source) => (
					<article
						key={source.id}
						id={`susut-asal-${source.id}`}
						className="ui-panel grid scroll-mt-24 gap-2"
					>
						<h4 className="text-sm font-semibold">{source.code}</h4>
						<dl className="ui-form-grid text-sm">
							{[
								{
									label: "Pentil sebelum → setelah sortasi",
									loss: source.sort,
								},
								{
									label: "Pentil setelah sortasi → petik",
									loss: source.picking,
								},
							].map(({ label, loss }) => (
								<div key={label} className="min-w-0">
									<dt className="text-meta text-muted">{label}</dt>
									<dd className="mt-1 font-semibold tabular-nums">
										{loss.lost == null
											? "Belum dapat dihitung"
											: fruit(loss.lost)}
										{loss.percent != null && ` · ${percent(loss.percent)}`}
									</dd>
								</div>
							))}
						</dl>
						{source.picking.lost == null ? (
							<p className="text-meta text-muted">
								Diperlukan catatan pentil dan petikan terakhir untuk semua pohon
								sumber. Setiap siklus harus terhubung ke satu kiriman.
							</p>
						) : source.sort.lost == null ? (
							<p className="text-meta text-muted">
								Jumlah sebelum dan setelah sortasi belum lengkap.
							</p>
						) : null}
					</article>
				))
			) : (
				<p className="ui-empty text-sm">
					Batch yang ditampilkan belum tertaut ke kiriman asal.
				</p>
			)}
		</section>
	);
}

export function LossDetails({
	report,
	view,
}: {
	report: LossReport;
	view: DetailView;
}) {
	const [query, setQuery] = useState("");
	const [page, setPage] = useState(1);
	const { title, note, columns } = labels[view];
	const search = query.trim().toLocaleLowerCase("id");
	const rows = detailRows(report, view).filter((row) =>
		[row.code, row.subtitle, row.source?.code]
			.join(" ")
			.toLocaleLowerCase("id")
			.includes(search),
	);
	const pageSize = 12;
	const pages = Math.max(1, Math.ceil(rows.length / pageSize));
	const safePage = Math.min(page, pages);
	const visible = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
	const sources = new Map<string, BatchSourceLoss>();
	for (const row of visible)
		if (row.source) sources.set(row.source.id, row.source);
	const percentLabel = view === "tree" ? "Susut buah (%)" : "Susut berat (%)";

	return (
		<section className="grid gap-3" aria-labelledby="loss-details-title">
			<div className="grid gap-1">
				<h3 className="font-semibold" id="loss-details-title">
					{title}
				</h3>
				<p className="max-w-prose text-sm text-muted">
					{note}
					{view !== "batch" && " Tanda — berarti data belum tersedia."}
				</p>
				{view === "batch" && (
					<details className="ui-disclosure max-w-prose text-sm">
						<summary className="font-semibold text-primary-dark">
							Cara membaca susut per batch
						</summary>
						<dl className="grid gap-2 pb-2 text-muted">
							<div>
								<dt className="font-semibold text-ink">Susut penyimpanan</dt>
								<dd>
									Pengurangan jumlah atau berat buah selama disimpan di gudang.
									Selisih berat saat timbang ulang bisa dicatat meski jumlah
									buah tetap sama.
								</dd>
							</div>
							<div>
								<dt className="font-semibold text-ink">Susut pengiriman</dt>
								<dd>
									Selisih berat yang dikirim dari gudang dan yang diterima toko.
									Angkanya dihitung setelah penerimaan toko dicatat.
								</dd>
							</div>
						</dl>
						<p className="pb-2 text-muted">
							Total batch dimulai dari stok setelah grading. Untuk susut pentil,
							buka kode kiriman asal di bawah kode batch.
						</p>
					</details>
				)}
			</div>
			<label className="ui-field w-full max-w-sm">
				Cari kode atau keterangan
				<input
					className="ui-input"
					type="search"
					value={query}
					onChange={(event) => {
						setQuery(event.currentTarget.value);
						setPage(1);
					}}
				/>
			</label>
			<DataTable
				caption={title}
				mobileLayout="rows"
				layout="metrics"
				emptyMessage={
					search
						? "Tidak ada rincian yang cocok."
						: "Belum ada rincian untuk periode dan status ini."
				}
				columns={[
					{ label: "Kode" },
					...[...columns, percentLabel].map((label) => ({
						label,
						numeric: true,
					})),
				]}
				rows={visible.map((row) => ({
					id: row.id,
					cells: [
						<span key="code">
							{row.code}
							<span className="data-table-meta">{row.subtitle}</span>
							{row.source !== undefined && (
								<BatchSourceLink source={row.source} />
							)}
						</span>,
						...row.values,
						row.rate ?? "—",
					],
				}))}
				mobileCards={visible.map((row) => (
					<DataCard
						key={row.id}
						title={row.code}
						subtitle={row.subtitle}
						note={
							row.source !== undefined && (
								<BatchSourceLink source={row.source} />
							)
						}
						action={
							row.rate && (
								<span className="data-card-rate">
									{row.rate}
									<span className="sr-only"> {percentLabel}</span>
								</span>
							)
						}
						facts={columns.map((label, index) => ({
							label,
							value: row.values[index],
						}))}
					/>
				))}
			/>
			{pages > 1 && (
				<nav
					className="flex flex-wrap items-center justify-between gap-2"
					aria-label="Halaman rincian susut"
				>
					<button
						className="ui-button ui-button--secondary"
						type="button"
						disabled={safePage <= 1}
						onClick={() => setPage(safePage - 1)}
					>
						Sebelumnya
					</button>
					<span className="text-sm text-muted">
						Halaman {safePage} dari {pages}
					</span>
					<button
						className="ui-button ui-button--secondary"
						type="button"
						disabled={safePage >= pages}
						onClick={() => setPage(safePage + 1)}
					>
						Berikutnya
					</button>
				</nav>
			)}
			{view === "batch" && visible.length > 0 && (
				<BatchSourceDetails sources={[...sources.values()]} />
			)}
		</section>
	);
}
