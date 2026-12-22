import {
	createFileRoute,
	Link,
	redirect,
	useRouterState,
} from "@tanstack/react-router";
import {
	ChevronLeft,
	ChevronRight,
	Search,
	SlidersHorizontal,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
	AuditActionBadge,
	AuditDetailPanel,
	AuditTimestamp,
} from "#/components/features/AuditDetailPanel";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import {
	AUDIT_ACTIONS,
	AUDIT_ENTITIES,
	type AuditEntry,
	type AuditFilters,
	auditEntityLabel,
	auditFilters,
} from "#/lib/admin-audit";
import { listAuditLogFn } from "#/server/functions/admin-audit";
import { getSessionFn } from "#/server/functions/auth";

export const Route = createFileRoute("/admin/audit-log")({
	validateSearch: auditFilters,
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		if (!session.isAdmin) throw redirect({ to: "/" });
		return listAuditLogFn({ data: deps });
	},
	component: AuditLogPage,
});

const entities = Object.entries(AUDIT_ENTITIES);
const groups = [...new Set(entities.map(([, entry]) => entry.group))];
const numbers = new Intl.NumberFormat("id-ID");

function AuditFilterForm({
	filters,
	people,
}: {
	filters: AuditFilters;
	people: { id: string; name: string }[];
}) {
	const id = useId();
	const navigate = Route.useNavigate();
	const loading = useRouterState({ select: (state) => state.isLoading });
	const [open, setOpen] = useState(false);
	const [error, setError] = useState(false);
	const endDate = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (error) endDate.current?.focus();
	}, [error]);
	const filterCount = [
		filters.entity,
		filters.action,
		filters.actor,
		filters.from || filters.to,
	].filter(Boolean).length;
	const active = filterCount > 0 || Boolean(filters.q);

	function apply(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const next = auditFilters.parse(
			Object.fromEntries(new FormData(event.currentTarget)),
		);
		if (next.from && next.to && next.from > next.to) {
			setError(true);
			setOpen(true);
			return;
		}
		setError(false);
		setOpen(false);
		void navigate({ search: next, resetScroll: false });
	}

	return (
		<form
			className="ui-panel audit-filters"
			aria-label="Cari dan filter audit"
			onSubmit={apply}
		>
			<div className="audit-searchbar">
				<label className="ui-field audit-search">
					<span className="sr-only">Cari aktivitas</span>
					<span className="audit-search-input">
						<Search size={18} aria-hidden="true" />
						<input
							className="ui-input"
							name="q"
							type="search"
							defaultValue={filters.q}
							maxLength={120}
							placeholder="Cari nama, kode, ID, atau keterangan"
						/>
					</span>
				</label>
				<button
					className="ui-button ui-button--primary"
					type="submit"
					disabled={loading}
				>
					Cari
				</button>
				<button
					type="button"
					className="ui-button ui-button--secondary audit-filter-toggle"
					aria-expanded={open}
					aria-controls={id}
					onClick={() => setOpen((value) => !value)}
				>
					<SlidersHorizontal size={16} aria-hidden="true" /> Filter{" "}
					{filterCount > 0 && <span>({filterCount})</span>}
				</button>
			</div>
			<div id={id} className="audit-filter-fields" data-open={open}>
				<label className="ui-field">
					Jenis data
					<select
						name="entity"
						className="ui-input"
						defaultValue={filters.entity}
					>
						<option value="">Semua data</option>
						{filters.entity &&
							!entities.some(([key]) => key === filters.entity) && (
								<option value={filters.entity}>{filters.entity}</option>
							)}
						{groups.map((group) => (
							<optgroup key={group} label={group}>
								{entities
									.filter(([, item]) => item.group === group)
									.map(([key, item]) => (
										<option key={key} value={key}>
											{item.label}
										</option>
									))}
							</optgroup>
						))}
					</select>
				</label>
				<label className="ui-field">
					Tindakan
					<select
						name="action"
						className="ui-input"
						defaultValue={filters.action}
					>
						<option value="">Semua tindakan</option>
						{Object.entries(AUDIT_ACTIONS).map(([key, label]) => (
							<option key={key} value={key}>
								{label}
							</option>
						))}
					</select>
				</label>
				<label className="ui-field">
					Pelaku
					<select
						name="actor"
						className="ui-input"
						defaultValue={filters.actor}
					>
						<option value="">Semua pengguna</option>
						{filters.actor &&
							!people.some((person) => person.id === filters.actor) && (
								<option value={filters.actor}>{filters.actor}</option>
							)}
						{people.map((person) => (
							<option key={person.id} value={person.id}>
								{person.name}
							</option>
						))}
					</select>
				</label>
				<label className="ui-field">
					Dari tanggal (WIB)
					<input
						name="from"
						className="ui-input"
						type="date"
						defaultValue={filters.from}
					/>
				</label>
				<label className="ui-field">
					Sampai tanggal (WIB)
					<input
						name="to"
						ref={endDate}
						className="ui-input"
						type="date"
						defaultValue={filters.to}
						aria-invalid={error || undefined}
						aria-describedby={error ? id + "-error" : undefined}
					/>
				</label>
				{error && (
					<p
						id={id + "-error"}
						role="alert"
						className="audit-filter-error text-error"
					>
						Tanggal akhir harus sama dengan atau setelah tanggal awal.
					</p>
				)}
				<button
					type="submit"
					disabled={loading}
					className="ui-button ui-button--secondary audit-filter-apply"
				>
					Terapkan filter
				</button>
			</div>
			{active && (
				<div className="audit-applied">
					<ul aria-label="Filter aktif">
						{filters.q && <li>Cari “{filters.q}”</li>}
						{filters.entity && <li>{auditEntityLabel(filters.entity)}</li>}
						{filters.action && <li>{AUDIT_ACTIONS[filters.action]}</li>}
						{filters.actor && (
							<li>
								{people.find((person) => person.id === filters.actor)?.name ??
									filters.actor}
							</li>
						)}
						{(filters.from || filters.to) && (
							<li>{[filters.from, filters.to].filter(Boolean).join(" – ")}</li>
						)}
					</ul>
					<Link
						className="audit-clear"
						to="/admin/audit-log"
						search={{}}
						resetScroll={false}
					>
						Reset filter
					</Link>
				</div>
			)}
		</form>
	);
}

function AuditLogPage() {
	const search = Route.useSearch();
	const { items, people, total, page, pages, offset } = Route.useLoaderData();
	const loading = useRouterState({ select: (state) => state.isLoading });
	const [selected, setSelected] = useState<AuditEntry | null>(null);
	const [detailOpen, setDetailOpen] = useState(false);
	const returnFocus = useRef<HTMLButtonElement | null>(null);
	const filtered = Boolean(
		search.q ||
			search.entity ||
			search.action ||
			search.actor ||
			search.from ||
			search.to,
	);
	const rowData = items.map((row) => {
		const name = auditEntityLabel(row.tableName);
		const reference = row.target ?? "ID " + row.recordId.slice(0, 8);
		const details = (
			<button
				key="detail"
				type="button"
				className="ui-button ui-button--secondary audit-open"
				onClick={(event) => {
					returnFocus.current = event.currentTarget;
					setSelected(row);
					setDetailOpen(true);
				}}
				aria-label={"Lihat detail " + row.reason + " " + reference}
			>
				Detail <ChevronRight size={16} aria-hidden="true" />
			</button>
		);
		const time = <AuditTimestamp key="time" value={row.changedAt} />;
		const badge = <AuditActionBadge key="action" action={row.action} />;
		return { row, name, reference, details, time, badge };
	});

	return (
		<WorkspaceShell
			title="Audit Log"
			subtitle="Telusuri perubahan data dan akses pengguna di seluruh kebun."
		>
			<AuditFilterForm
				key={JSON.stringify({ ...search, page: 1 })}
				filters={search}
				people={people}
			/>
			<section
				id="audit-results"
				className="audit-results"
				aria-label="Hasil audit"
				aria-busy={loading}
			>
				<header className="audit-results-heading">
					<h2 className="font-semibold">Aktivitas tercatat</h2>
					<output>
						{loading ? "Memuat aktivitas…" : numbers.format(total) + " catatan"}
					</output>
				</header>
				<DataTable
					caption="Daftar aktivitas audit"
					columns={[
						"Waktu",
						"Tindakan",
						"Pelaku",
						"Data terdampak",
						"Keterangan",
						"Detail",
					].map((label) => ({ label }))}
					emptyMessage={
						filtered
							? "Tidak ada catatan yang cocok. Ubah pencarian atau reset filter."
							: "Belum ada aktivitas yang tercatat."
					}
					rows={rowData.map(
						({ row, name, reference, details, time, badge }) => ({
							id: row.id,
							cells: [
								time,
								badge,
								row.actor,
								<span key="target" className="audit-row-target">
									<strong>{reference}</strong>
									<span>{name}</span>
								</span>,
								<span key="reason" className="audit-row-reason">
									{row.reason}
								</span>,
								details,
							],
						}),
					)}
					mobileCards={rowData.map(
						({ row, name, reference, details, time, badge }) => (
							<DataCard
								key={row.id}
								title={reference}
								subtitle={name}
								action={details}
								facts={[
									{ label: "Tindakan", value: badge },
									{ label: "Waktu", value: time },
									{ label: "Pelaku", value: row.actor },
									{ label: "Keterangan", value: row.reason },
								]}
							/>
						),
					)}
				/>
				{pages > 1 && (
					<nav className="audit-page-nav" aria-label="Halaman audit log">
						<span>
							{numbers.format(offset + 1)}–
							{numbers.format(offset + items.length)} dari{" "}
							{numbers.format(total)} catatan
						</span>
						<div>
							{page > 1 && (
								<Link
									to="/admin/audit-log"
									search={{ ...search, page: page - 1 }}
									hash="audit-results"
									className="ui-button ui-button--secondary"
									aria-label="Halaman sebelumnya"
								>
									<ChevronLeft size={17} aria-hidden="true" />
								</Link>
							)}
							<span>
								Halaman {numbers.format(page)} dari {numbers.format(pages)}
							</span>
							{page < pages && (
								<Link
									to="/admin/audit-log"
									search={{ ...search, page: page + 1 }}
									hash="audit-results"
									className="ui-button ui-button--secondary"
									aria-label="Halaman berikutnya"
								>
									<ChevronRight size={17} aria-hidden="true" />
								</Link>
							)}
						</div>
					</nav>
				)}
			</section>
			<AuditDetailPanel
				open={detailOpen}
				selected={selected}
				select={setSelected}
				close={() => setDetailOpen(false)}
				returnFocus={returnFocus}
			/>
		</WorkspaceShell>
	);
}
