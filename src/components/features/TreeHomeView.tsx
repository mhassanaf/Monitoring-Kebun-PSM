import { Link, useRouter } from "@tanstack/react-router";
import { ChevronRight, Layers, QrCode, Search } from "lucide-react";
import { useRef, useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { QrScannerModal } from "#/components/features/QrScannerModal";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { treeReturnPath } from "#/lib/tree-link";
import { findTreeByCodeFn } from "#/server/functions/trees";

interface TreeHomeViewProps {
	farmName: string;
	recordedTodayCount: number;
	totalTrees: number;
	blocks: {
		id: string;
		code: string;
		name: string;
		totalTrees: number;
		recordedCount: number;
	}[];
	title?: "Beranda" | "Pohon";
	canCreateDispatch?: boolean;
}

export function TreeHomeView({
	farmName,
	recordedTodayCount,
	totalTrees,
	blocks,
	title = "Beranda",
	canCreateDispatch,
}: TreeHomeViewProps) {
	const router = useRouter();
	const [searchCode, setSearchCode] = useState("");
	const [searchError, setSearchError] = useState<string | null>(null);
	const [scannerOpen, setScannerOpen] = useState(false);
	const scannerTriggerRef = useRef<HTMLButtonElement>(null);

	const openTree = async (code: string, signal?: AbortSignal) => {
		if (signal?.aborted) return;

		if (/^https?:\/\//i.test(code)) {
			const labelPath = treeReturnPath(new URL(code).pathname);
			if (!labelPath) throw new Error("QR ini tidak berisi tautan pohon.");
			window.location.assign(labelPath);
			return;
		}

		const result = await findTreeByCodeFn({ data: { code }, signal });
		if (signal?.aborted) return;
		if (!result.found) {
			throw new Error(
				`Pohon dengan ID "${code.toUpperCase()}" tidak ditemukan di ${farmName}.`,
			);
		}

		await router.navigate({
			to: "/pohon/$treeId",
			params: { treeId: result.treeId },
		});
		if (!signal?.aborted) setScannerOpen(false);
	};

	const handleLookup = async (codeValue: string) => {
		setSearchError(null);
		const code = codeValue.trim();
		if (!code) return;
		try {
			await openTree(code);
		} catch (err) {
			setSearchError(
				err instanceof Error ? err.message : "Gagal mencari pohon.",
			);
		}
	};

	return (
		<WorkspaceShell
			title={title}
			actions={
				canCreateDispatch && (
					<Link
						to="/pohon/kiriman-petik"
						className="ui-button ui-button--primary"
					>
						Kiriman petik
					</Link>
				)
			}
		>
			<div className="ui-panel tree-overview">
				<section
					aria-labelledby="tree-today"
					className="block-progress tree-overview-progress"
				>
					<h2 id="tree-today" className="font-semibold">
						Pendataan hari ini
					</h2>
					{totalTrees ? (
						<p className="tree-overview-count">
							{recordedTodayCount} dari {totalTrees} pohon
						</p>
					) : (
						<p className="text-sm text-muted">
							Belum ada pohon aktif di kebun ini.
						</p>
					)}
					{totalTrees > 0 && (
						<progress
							value={recordedTodayCount}
							max={totalTrees}
							aria-labelledby="tree-today"
						/>
					)}
				</section>

				<section className="tree-overview-lookup" aria-labelledby="tree-lookup">
					<h2 id="tree-lookup" className="font-semibold">
						Temukan pohon
					</h2>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							void handleLookup(searchCode);
						}}
						className="tree-lookup-form"
					>
						<label htmlFor="tree-id-input" className="sr-only">
							ID pohon
						</label>
						<div className="flex gap-2">
							<span className="ui-search flex-1">
								<Search size={17} aria-hidden="true" />
								<input
									id="tree-id-input"
									type="search"
									value={searchCode}
									onChange={(e) => setSearchCode(e.target.value)}
									placeholder="Masukkan ID pohon"
									className="ui-input"
								/>
							</span>
							<button
								type="submit"
								className="ui-button ui-button--secondary shrink-0"
							>
								Cari
							</button>
						</div>
					</form>
					<button
						type="button"
						ref={scannerTriggerRef}
						aria-haspopup="dialog"
						onClick={() => setScannerOpen(true)}
						className="ui-button ui-button--secondary tree-qr-action"
					>
						<QrCode size={17} aria-hidden="true" />
						Pindai QR pohon
					</button>
					<FormErrorBox message={searchError} />
				</section>
			</div>

			<section className="grid gap-3" aria-labelledby="tree-blocks">
				<h2 id="tree-blocks" className="font-semibold">
					Blok kebun
				</h2>
				{blocks.length ? (
					<div className="tree-card-grid">
						{blocks.map((blk) => (
							<Link
								key={blk.id}
								to="/blok/$blockId"
								params={{ blockId: blk.id }}
								className="ui-panel home-shortcut tree-list-link block-progress"
							>
								<span className="home-shortcut-icon">
									<Layers size={18} aria-hidden="true" />
								</span>
								<span className="grid min-w-0 gap-1">
									<strong className="text-sm">{blk.name}</strong>
									<span className="text-meta text-muted tabular-nums">
										{blk.totalTrees
											? `${blk.recordedCount} dari ${blk.totalTrees} pohon didata`
											: "Belum ada pohon"}
									</span>
									{blk.totalTrees > 0 && (
										<progress
											value={blk.recordedCount}
											max={blk.totalTrees}
											aria-label={`Kelengkapan pendataan ${blk.name}`}
										/>
									)}
								</span>
								<ChevronRight
									size={17}
									aria-hidden="true"
									className="home-shortcut-chevron"
								/>
							</Link>
						))}
					</div>
				) : (
					<p className="ui-empty text-sm">Belum ada blok di kebun ini.</p>
				)}
			</section>

			<QrScannerModal
				open={scannerOpen}
				triggerRef={scannerTriggerRef}
				onClose={() => setScannerOpen(false)}
				onDetected={openTree}
			/>
		</WorkspaceShell>
	);
}
