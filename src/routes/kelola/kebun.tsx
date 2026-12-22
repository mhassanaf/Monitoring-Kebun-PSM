import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import {
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Plus,
	Search,
	X,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { DeleteMasterRecordButton } from "#/components/features/DeleteMasterRecordButton";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { COMMODITY_LABELS, formatIndonesianDate } from "#/lib/glossary";
import {
	createBlockSchema,
	createFarmSchema,
	createTreesSchema,
	farmTreeSearchSchema,
} from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import {
	createBlockFn,
	createFarmFn,
	createTreesFn,
	getFarmManagementFn,
} from "#/server/functions/farm-management";

export const Route = createFileRoute("/kelola/kebun")({
	validateSearch: farmTreeSearchSchema,
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getFarmManagementFn({ data: deps });
	},
	component: ManageFarmsPage,
});

const formTitles = {
	farm: "Tambah kebun",
	block: "Tambah blok",
	tree: "Tambah pohon",
} as const;
type FarmForm = keyof typeof formTitles;
const treeCount = new Intl.NumberFormat("id-ID");

function ManageFarmsPage() {
	const { session, farms, blocks } = Route.useLoaderData();
	const router = useRouter();
	const activeFarm = session.activeFarm;
	const canDelete = session.isAdmin || session.activeRole === "supervisor";

	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const [activeForm, setActiveForm] = useState<FarmForm | null>(null);
	const dialogRef = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = dialogRef.current;
		if (activeForm && dialog && !dialog.open) dialog.showModal();
		else if (!activeForm && dialog?.open) dialog.close();
	}, [activeForm]);

	function dismissForm() {
		if (busy) return;
		setError(null);
		setActiveForm(null);
	}

	function openForm(form: FarmForm) {
		setNotice(null);
		setError(null);
		setActiveForm(form);
	}

	// New farm form
	const [farmCode, setFarmCode] = useState("");
	const [farmName, setFarmName] = useState("");
	const [farmCommodity, setFarmCommodity] = useState("");

	// New block form
	const [blockCode, setBlockCode] = useState("");
	const [blockName, setBlockName] = useState("");

	// Bulk / single tree form
	const [treeBlockId, setTreeBlockId] = useState(blocks[0]?.id ?? "");
	const [treePrefix, setTreePrefix] = useState(
		`${activeFarm.code}-${blocks[0]?.code ?? "B01"}`,
	);
	const [startNumber, setStartNumber] = useState("101");
	const [endNumber, setEndNumber] = useState("105");
	const [plantedOn, setPlantedOn] = useState("");
	const selectedBlock =
		blocks.find((block) => block.id === treeBlockId) ?? blocks[0];
	const selectedPrefix =
		selectedBlock?.id === treeBlockId
			? treePrefix
			: selectedBlock
				? `${activeFarm.code}-${selectedBlock.code}`
				: "";

	if (!activeFarm) return null;

	async function afterDelete(label: string) {
		setError(null);
		setNotice(`${label} berhasil dihapus.`);
		await router.invalidate();
	}

	const handleCreateFarm = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setNotice(null);
		const parsed = createFarmSchema.safeParse({
			code: farmCode,
			name: farmName,
			commodity: farmCommodity,
		});
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Data kebun belum valid.");
			return;
		}
		setBusy(true);
		try {
			await createFarmFn({ data: parsed.data });
			setFarmCode("");
			setFarmName("");
			setFarmCommodity("");
			setNotice("Kebun baru berhasil ditambahkan.");
			setActiveForm(null);
			await router.invalidate();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menambah kebun.");
		} finally {
			setBusy(false);
		}
	};

	const handleCreateBlock = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setNotice(null);
		const parsed = createBlockSchema.safeParse({
			farmId: activeFarm.id,
			code: blockCode,
			name: blockName,
		});
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Data blok belum valid.");
			return;
		}
		setBusy(true);
		try {
			await createBlockFn({ data: parsed.data });
			setBlockCode("");
			setBlockName("");
			setNotice(`Blok baru ditambahkan ke ${activeFarm.name}.`);
			setActiveForm(null);
			await router.invalidate();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal menambah blok.");
		} finally {
			setBusy(false);
		}
	};

	const handleCreateTrees = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setNotice(null);
		const parsed = createTreesSchema.safeParse({
			blockId: selectedBlock?.id ?? "",
			prefix: selectedPrefix,
			startNumber,
			endNumber,
			plantedOn: plantedOn || null,
		});
		if (!parsed.success) {
			setError(parsed.error.issues[0]?.message ?? "Data pohon belum valid.");
			return;
		}
		setBusy(true);
		try {
			const created = await createTreesFn({ data: parsed.data });
			setNotice(`${created.length} pohon berhasil didaftarkan.`);
			setActiveForm(null);
			await router.invalidate();
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal mendaftarkan pohon.",
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<WorkspaceShell
			title="Kebun, blok, dan pohon"
			subtitle={COMMODITY_LABELS[activeFarm.commodity] ?? activeFarm.commodity}
			actions={
				<Link
					to="/kelola/label"
					className="ui-button ui-button--primary w-full sm:w-auto shrink-0"
				>
					Cetak Label QR
				</Link>
			}
		>
			{!activeForm && <FormErrorBox message={error} />}
			{notice && (
				<output className="block ui-alert ui-alert--success">{notice}</output>
			)}

			<fieldset className="farm-create-actions" aria-label="Tambah data">
				{(["farm", "block", "tree"] as const).map((form) => (
					<button
						key={form}
						type="button"
						aria-haspopup="dialog"
						disabled={form === "tree" && !blocks.length}
						className="ui-button ui-button--secondary"
						onClick={() => openForm(form)}
					>
						<Plus size={16} aria-hidden="true" />
						{formTitles[form]}
					</button>
				))}
			</fieldset>
			{!blocks.length && (
				<p className="text-sm text-muted">
					Tambahkan blok terlebih dahulu untuk mendaftarkan pohon.
				</p>
			)}
			<dialog
				ref={dialogRef}
				className="farm-create-dialog"
				aria-labelledby="farm-dialog-title"
				onCancel={(event) => {
					event.preventDefault();
					dismissForm();
				}}
			>
				<div className="farm-dialog-heading">
					<h2 id="farm-dialog-title" className="text-lg font-semibold">
						{activeForm && formTitles[activeForm]}
					</h2>
					<button
						type="button"
						className="ui-button ui-button--secondary farm-dialog-close"
						aria-label="Tutup formulir"
						disabled={busy}
						onClick={dismissForm}
					>
						<X size={18} aria-hidden="true" />
					</button>
				</div>
				{activeForm && activeForm !== "farm" && (
					<p className="text-sm text-muted mb-3">Kebun {activeFarm.name}</p>
				)}
				{activeForm === "tree" && (
					<p className="text-sm text-muted mb-3">
						Untuk satu pohon, isi nomor awal dan akhir dengan angka yang sama.
					</p>
				)}
				<FormErrorBox message={error} />
				{activeForm === "farm" && (
					<form onSubmit={handleCreateFarm} className="ui-form-fields">
						<div>
							<label
								htmlFor="farm-code"
								className="block text-sm font-semibold text-ink mb-1.5"
							>
								Kode kebun
							</label>
							<input
								id="farm-code"
								type="text"
								value={farmCode}
								onChange={(e) => setFarmCode(e.target.value)}
								placeholder="ARJ"
								className="ui-input w-full"
							/>
						</div>
						<div>
							<label
								htmlFor="farm-name"
								className="block text-sm font-semibold text-ink mb-1.5"
							>
								Nama kebun
							</label>
							<input
								id="farm-name"
								type="text"
								value={farmName}
								onChange={(e) => setFarmName(e.target.value)}
								placeholder="Kebun Pangalengan"
								className="ui-input w-full"
							/>
						</div>
						<div>
							<label
								htmlFor="farm-commodity"
								className="block text-sm font-semibold text-ink mb-1.5"
							>
								Komoditas
							</label>
							<input
								maxLength={40}
								placeholder="Nama komoditas"
								id="farm-commodity"
								value={farmCommodity}
								onChange={(e) => setFarmCommodity(e.target.value)}
								className="ui-input w-full"
							/>
						</div>
						<button
							type="submit"
							disabled={busy}
							className="ui-button ui-button--primary w-full"
						>
							Simpan Kebun
						</button>
					</form>
				)}
				{activeForm === "block" && (
					<form onSubmit={handleCreateBlock} className="ui-form-fields">
						<div>
							<label
								htmlFor="block-code"
								className="block text-sm font-semibold text-ink mb-1.5"
							>
								Kode blok
							</label>
							<input
								id="block-code"
								type="text"
								value={blockCode}
								onChange={(e) => setBlockCode(e.target.value)}
								placeholder="B05"
								className="ui-input w-full"
							/>
						</div>
						<div>
							<label
								htmlFor="block-name"
								className="block text-sm font-semibold text-ink mb-1.5"
							>
								Nama blok
							</label>
							<input
								id="block-name"
								type="text"
								value={blockName}
								onChange={(e) => setBlockName(e.target.value)}
								placeholder="Blok 05"
								className="ui-input w-full"
							/>
						</div>
						<button
							type="submit"
							disabled={busy}
							className="ui-button ui-button--primary w-full"
						>
							Simpan Blok
						</button>
					</form>
				)}
				{activeForm === "tree" && (
					<form onSubmit={handleCreateTrees} className="ui-form-fields">
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div>
								<label
									htmlFor="tree-block-id"
									className="block text-sm font-semibold text-ink mb-1.5"
								>
									Blok tujuan
								</label>
								<select
									id="tree-block-id"
									value={selectedBlock?.id ?? ""}
									onChange={(e) => {
										const id = e.target.value;
										setTreeBlockId(id);
										const blk = blocks.find((b) => b.id === id);
										if (blk) setTreePrefix(`${activeFarm.code}-${blk.code}`);
									}}
									className="ui-input w-full"
								>
									{blocks.map((b) => (
										<option key={b.id} value={b.id}>
											{b.name} ({b.code})
										</option>
									))}
								</select>
							</div>
							<div>
								<label
									htmlFor="tree-prefix"
									className="block text-sm font-semibold text-ink mb-1.5"
								>
									Prefix ID pohon
								</label>
								<input
									id="tree-prefix"
									type="text"
									value={selectedPrefix}
									onChange={(e) => {
										setTreeBlockId(selectedBlock?.id ?? "");
										setTreePrefix(e.target.value);
									}}
									placeholder="ARJ-B03"
									className="ui-input w-full"
								/>
							</div>
						</div>
						<div className="grid grid-cols-2 gap-3">
							<div>
								<label
									htmlFor="tree-start-num"
									className="block text-sm font-semibold text-ink mb-1.5"
								>
									Nomor awal
								</label>
								<input
									id="tree-start-num"
									type="number"
									value={startNumber}
									onChange={(e) => setStartNumber(e.target.value)}
									className="ui-input w-full"
								/>
							</div>
							<div>
								<label
									htmlFor="tree-end-num"
									className="block text-sm font-semibold text-ink mb-1.5"
								>
									Nomor akhir
								</label>
								<input
									id="tree-end-num"
									type="number"
									value={endNumber}
									onChange={(e) => setEndNumber(e.target.value)}
									className="ui-input w-full"
								/>
							</div>
						</div>
						<div>
							<label
								htmlFor="tree-planted-on"
								className="block text-sm font-semibold text-ink mb-1.5"
							>
								Tanggal tanam (opsional)
							</label>
							<input
								id="tree-planted-on"
								type="date"
								value={plantedOn}
								onChange={(e) => setPlantedOn(e.target.value)}
								className="ui-input w-full"
							/>
						</div>
						<button
							type="submit"
							disabled={busy || !selectedBlock}
							className="ui-button ui-button--primary w-full"
						>
							Daftarkan Pohon
						</button>
					</form>
				)}
			</dialog>
			<div className="grid gap-3 md:grid-cols-2 items-start">
				<section className="ui-panel ui-form-panel">
					<h2 className="text-base font-semibold">
						Daftar kebun ({farms.length})
					</h2>
					{farms.map((f) => (
						<div
							key={f.id}
							className="flex items-center justify-between gap-3 py-1 text-meta"
						>
							<div className="min-w-0 break-words">
								<p>
									{f.code} · {f.name}
								</p>
								<p className="text-muted">
									{COMMODITY_LABELS[f.commodity] ?? f.commodity}
								</p>
							</div>
							{canDelete &&
								session.assignments.some(
									({ farm, role }) =>
										farm.id === f.id &&
										(role === "admin" || role === "supervisor"),
								) && (
									<DeleteMasterRecordButton
										kind="farm"
										id={f.id}
										name={`${f.name} (${f.code})`}
										disabled={busy}
										onDeleted={async () => {
											if (f.id === activeFarm.id) {
												await router.navigate({
													to: "/pilih-kebun",
													replace: true,
													reloadDocument: true,
												});
											} else {
												await afterDelete("Kebun");
											}
										}}
									/>
								)}
						</div>
					))}
				</section>
				<section className="ui-panel ui-form-panel">
					<h2 className="text-base font-semibold">
						Blok aktif ({blocks.length})
					</h2>
					{blocks.map((b) => (
						<div
							key={b.id}
							className="flex items-center justify-between gap-3 py-1 text-meta"
						>
							<div className="min-w-0 break-words">
								<Link
									to="/kelola/kebun"
									search={{ blockId: b.id }}
									hash="pohon-terdaftar"
									className="farm-block-link"
									aria-label={`Lihat daftar pohon di ${b.name}`}
								>
									{b.code} · {b.name}
								</Link>
								<p className="text-muted tabular-nums">
									{treeCount.format(b.treeCount)} pohon
								</p>
							</div>
							{canDelete && (
								<DeleteMasterRecordButton
									kind="block"
									id={b.id}
									name={`${b.name} (${b.code})`}
									disabled={busy}
									onDeleted={() => afterDelete("Blok")}
								/>
							)}
						</div>
					))}
				</section>
			</div>
			<FarmTreeDirectory
				canDelete={canDelete}
				busy={busy}
				onDeleted={() => afterDelete("Pohon")}
			/>
		</WorkspaceShell>
	);
}

function FarmTreeDirectory({
	canDelete,
	busy,
	onDeleted,
}: {
	canDelete: boolean;
	busy: boolean;
	onDeleted: () => Promise<void>;
}) {
	const { blockId, blocks, trees, total, page, pages, offset } =
		Route.useLoaderData();
	const { q } = Route.useSearch();
	const navigate = Route.useNavigate();
	const loading = useRouterState({ select: (state) => state.isLoading });
	const [query, setQuery] = useState(q);
	useEffect(() => setQuery(q), [q]);
	const selectedBlock = blocks.find((entry) => entry.id === blockId);
	const blockNames = new Map(blocks.map((entry) => [entry.id, entry.name]));
	const resultLabel =
		pages > 1
			? `${treeCount.format(offset + 1)}–${treeCount.format(offset + trees.length)} dari ${treeCount.format(total)} pohon`
			: `${treeCount.format(total)} pohon`;

	function applySearch(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const trimmed = query.trim();
		setQuery(trimmed);
		void navigate({
			search: { blockId, q: trimmed },
			resetScroll: false,
		});
	}

	function changePage(next: number) {
		if (next < 1 || next > pages) return;
		void navigate({
			search: { blockId, q, page: next },
			resetScroll: false,
		});
	}

	const treeRows = trees.map((tree) => ({
		id: tree.id,
		code: tree.code,
		blockName: blockNames.get(tree.blockId) ?? "—",
		date: tree.plantedOn ? formatIndonesianDate(tree.plantedOn) : null,
		status: (
			<span
				className={
					tree.isActive ? "ui-status ui-status--positive" : "ui-status"
				}
			>
				{tree.isActive ? "Aktif" : "Nonaktif"}
			</span>
		),
		action: canDelete && (
			<DeleteMasterRecordButton
				kind="tree"
				id={tree.id}
				name={tree.code}
				disabled={busy}
				onDeleted={onDeleted}
			/>
		),
	}));

	return (
		<section
			id="pohon-terdaftar"
			className="farm-tree-directory"
			aria-labelledby="registered-trees-heading"
		>
			<div className="farm-tree-heading">
				<h2
					id="registered-trees-heading"
					className="text-section font-semibold"
				>
					Pohon terdaftar
				</h2>
				<form
					className="farm-tree-filters"
					aria-label="Cari dan filter pohon"
					onSubmit={applySearch}
				>
					<label className="tree-phase-filter">
						<span className="sr-only">Blok</span>
						<ChevronDown size={16} aria-hidden="true" />
						<select
							className="ui-input"
							value={blockId}
							disabled={!blocks.length}
							onChange={(event) =>
								void navigate({
									search: { blockId: event.currentTarget.value, q },
									resetScroll: false,
								})
							}
						>
							<option value="">Semua blok</option>
							{blocks.map((entry) => (
								<option key={entry.id} value={entry.id}>
									{entry.name}
								</option>
							))}
						</select>
					</label>
					<div className="farm-tree-search">
						<label className="ui-search">
							<span className="sr-only">Cari ID pohon</span>
							<Search size={16} aria-hidden="true" />
							<input
								type="search"
								className="ui-input"
								value={query}
								onChange={(event) => setQuery(event.currentTarget.value)}
								maxLength={80}
								placeholder="Cari ID pohon"
							/>
						</label>
						<button type="submit" className="ui-button ui-button--secondary">
							Cari
						</button>
					</div>
				</form>
			</div>
			<div className="farm-tree-results">
				<div className="farm-tree-result-summary">
					<output className="text-meta text-muted tabular-nums">
						{resultLabel}
					</output>
					{(q || blockId) && (
						<Link
							to="/kelola/kebun"
							search={{}}
							resetScroll={false}
							className="farm-block-link text-meta"
							onClick={() => setQuery("")}
						>
							Reset filter
						</Link>
					)}
				</div>
				{pages > 1 && (
					<nav
						className="tree-directory-pagination"
						aria-label="Halaman daftar pohon"
					>
						<button
							type="button"
							className="ui-button ui-button--secondary"
							aria-label="Halaman sebelumnya"
							disabled={page === 1}
							onClick={() => changePage(page - 1)}
						>
							<ChevronLeft size={17} aria-hidden="true" />
							<span>Sebelumnya</span>
						</button>
						<span className="tree-directory-page">
							Halaman {page} dari {pages}
						</span>
						<button
							type="button"
							className="ui-button ui-button--secondary"
							aria-label="Halaman berikutnya"
							disabled={page === pages}
							onClick={() => changePage(page + 1)}
						>
							<span>Berikutnya</span>
							<ChevronRight size={17} aria-hidden="true" />
						</button>
					</nav>
				)}
			</div>
			<div aria-busy={loading || undefined}>
				<DataTable
					caption="Daftar pohon terdaftar"
					emptyMessage={
						q
							? "ID pohon tidak ditemukan. Ubah pencarian atau pilih blok lain."
							: selectedBlock
								? `Belum ada pohon di ${selectedBlock.name}.`
								: "Belum ada pohon terdaftar di kebun ini."
					}
					columns={[
						{ label: "ID pohon", width: canDelete ? "27%" : "34%" },
						{ label: "Blok" },
						{ label: "Tanggal tanam" },
						{ label: "Status", width: "15%" },
						...(canDelete ? [{ label: "Aksi", width: "7rem" }] : []),
					]}
					mobileLayout="rows"
					mobileCards={treeRows.map((row) => (
						<DataCard
							key={row.id}
							title={
								<Link
									to="/pohon/$treeId"
									params={{ treeId: row.id }}
									className="data-card-link"
								>
									{row.code}
								</Link>
							}
							subtitle={
								<>
									{row.blockName}
									<span className="block">
										{row.date
											? `Ditanam ${row.date}`
											: "Tanggal tanam belum diisi"}
									</span>
								</>
							}
							action={
								<div className="grid justify-items-end">
									{row.status}
									{row.action}
								</div>
							}
						/>
					))}
					rows={treeRows.map((row) => ({
						id: row.id,
						cells: [
							<Link
								key="code"
								to="/pohon/$treeId"
								params={{ treeId: row.id }}
								className="data-table-link"
							>
								{row.code}
							</Link>,
							row.blockName,
							row.date ?? "—",
							row.status,
							...(canDelete ? [row.action] : []),
						],
					}))}
				/>
			</div>
		</section>
	);
}
