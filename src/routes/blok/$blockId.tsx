import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { DataTable } from "#/components/features/DataTable";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import type { Phase } from "#/db/types";
import { PHASE_LABELS, PHASE_ORDER } from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import { getBlockTreesFn } from "#/server/functions/trees";

export const Route = createFileRoute("/blok/$blockId")({
	loader: async ({ params }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		return await getBlockTreesFn({ data: { blockId: params.blockId } });
	},
	remountDeps: ({ params }) => params.blockId,
	component: BlockTreesPage,
});

type FilterKey = "all" | "unrecorded" | Phase;
const PAGE_SIZE = 20;
const treeCount = new Intl.NumberFormat("id-ID");

function BlockTreesPage() {
	const { block, trees } = Route.useLoaderData();
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState<FilterKey>("all");
	const [requestedPage, setRequestedPage] = useState(1);
	const resultsRef = useRef<HTMLElement>(null);

	const filteredTrees = useMemo(() => {
		const q = query.trim().toLowerCase();
		return trees.filter((t) => {
			if (q && !t.code.toLowerCase().includes(q)) return false;
			if (filter === "unrecorded") return !t.hasAnyRecord;
			if (filter !== "all") return t.lastPhase === filter;
			return true;
		});
	}, [trees, query, filter]);

	const total = filteredTrees.length;
	const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const page = Math.min(requestedPage, pages);
	const offset = (page - 1) * PAGE_SIZE;
	const visibleTrees = filteredTrees.slice(offset, offset + PAGE_SIZE);
	const resultLabel =
		pages > 1
			? `${treeCount.format(offset + 1)}–${treeCount.format(offset + visibleTrees.length)} dari ${treeCount.format(total)} pohon`
			: `${treeCount.format(total)} pohon`;

	function changePage(next: number) {
		setRequestedPage(next);
		resultsRef.current?.focus({ preventScroll: true });
		resultsRef.current?.scrollIntoView({ block: "start" });
	}

	return (
		<WorkspaceShell
			title={block.name}
			actions={
				<fieldset className="tree-directory-filters">
					<legend className="sr-only">Filter pohon</legend>
					<label className="ui-search">
						<span className="sr-only">Cari ID pohon</span>
						<Search size={16} aria-hidden="true" />
						<input
							type="search"
							className="ui-input"
							value={query}
							onChange={(event) => {
								setQuery(event.currentTarget.value);
								setRequestedPage(1);
							}}
							placeholder="Cari ID pohon"
						/>
					</label>
					<label className="tree-phase-filter">
						<span className="sr-only">Fase pohon</span>
						<ChevronDown size={14} aria-hidden="true" />
						<select
							className="ui-input"
							value={filter}
							onChange={(event) => {
								setFilter(event.currentTarget.value as FilterKey);
								setRequestedPage(1);
							}}
						>
							<option value="all">Semua fase</option>
							<option value="unrecorded">Belum didata</option>
							{PHASE_ORDER.map((phase) => (
								<option key={phase} value={phase}>
									{PHASE_LABELS[phase]}
								</option>
							))}
						</select>
					</label>
				</fieldset>
			}
		>
			<section
				ref={resultsRef}
				tabIndex={-1}
				className="tree-directory"
				aria-label="Daftar pohon"
			>
				<DataTable
					caption="Daftar pohon"
					layout="compact"
					columns={[{ label: "ID pohon" }, { label: "Fase terakhir" }]}
					emptyMessage={
						trees.length
							? "Tidak ada pohon yang cocok. Ubah ID pohon atau pilih fase lain."
							: "Belum ada pohon di blok ini."
					}
					rows={visibleTrees.map((tree) => ({
						id: tree.id,
						cells: [
							<Link
								key="code"
								to="/pohon/$treeId"
								params={{ treeId: tree.id }}
								className="tree-row-link"
							>
								{tree.code}
							</Link>,
							<span key="phase" className="tree-row-phase">
								<span
									className={
										tree.lastPhase
											? "ui-status ui-status--positive"
											: "ui-status"
									}
								>
									{tree.lastPhase
										? PHASE_LABELS[tree.lastPhase]
										: tree.hasAnyRecord
											? "Belum ada fase"
											: "Belum didata"}
								</span>
								<ChevronRight size={16} aria-hidden="true" />
							</span>,
						],
					}))}
				/>
				<div className="tree-directory-footer">
					<output className="text-meta text-muted">{resultLabel}</output>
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
			</section>
		</WorkspaceShell>
	);
}
