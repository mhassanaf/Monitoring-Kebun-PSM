import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
	ChartColumn,
	ChevronRight,
	ClipboardCheck,
	ReceiptText,
	Settings2,
	Sprout,
	Trees,
	Truck,
	Warehouse,
} from "lucide-react";
import { TreeHomeView } from "#/components/features/TreeHomeView";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import { getSessionFn } from "#/server/functions/auth";
import { getTreeHomeFn } from "#/server/functions/trees";

export const Route = createFileRoute("/")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) {
			throw redirect({ to: "/login" });
		}
		if (!session.activeFarm || !session.activeRole) {
			throw redirect({ to: "/pilih-kebun" });
		}
		if (session.activeRole === "management") {
			throw redirect({ to: "/rekap" });
		}

		const homeData = await getTreeHomeFn();
		return { homeData };
	},
	component: HomePage,
});

function HomePage() {
	const { homeData } = Route.useLoaderData();
	const {
		session,
		recordedTodayCount,
		totalTrees,
		blocks,
		pendingVerificationCount,
	} = homeData;
	const role = session.activeRole ?? "field_officer";
	const farm = session.activeFarm;
	if (!farm) return null;

	if (role === "field_officer") {
		return (
			<TreeHomeView
				farmName={farm.name}
				recordedTodayCount={recordedTodayCount}
				totalTrees={totalTrees}
				blocks={blocks}
				canCreateDispatch
			/>
		);
	}

	const supervisor = role === "supervisor" || role === "admin";
	const shortcuts = supervisor
		? ([
				{
					to: "/rekap",
					title: "Rekap dan susut",
					description: "Lihat ringkasan dan laporan petugas",
					icon: ChartColumn,
				},
				{
					to: "/kelola/kebun",
					title: "Kebun dan label",
					description: "Kelola blok, pohon, dan label QR",
					icon: Sprout,
				},
				{
					to: "/kelola/master-data",
					title: "Master data",
					description: "Kelola gudang, grade, dan pembeli",
					icon: Settings2,
				},
			] as const)
		: ([
				{
					to: "/pohon",
					title: "Pohon",
					description: "Catat fase dan pengukuran",
					icon: Trees,
				},
				{
					to: "/stok",
					title: "Stok gudang",
					description: "Terima hasil petik dan pantau stok",
					icon: Warehouse,
				},
				{
					to: "/distribusi",
					title: "Distribusi",
					description: "Kelola surat jalan dan penerimaan toko",
					icon: Truck,
				},
				{
					to: "/penjualan",
					title: "Pembayaran",
					description: "Lihat tagihan dan catat pembayaran",
					icon: ReceiptText,
				},
				{
					to: "/kelola/kebun",
					title: "Kebun dan label",
					description: "Daftarkan pohon dan cetak label QR",
					icon: Sprout,
				},
			] as const);

	return (
		<WorkspaceShell title="Beranda">
			{supervisor && pendingVerificationCount > 0 && (
				<section className="home-priority">
					<div className="home-priority-icon">
						<ClipboardCheck size={23} aria-hidden="true" />
					</div>
					<div className="home-priority-content">
						<h2 className="font-semibold">Menunggu verifikasi</h2>
						<p className="mt-1 text-sm">
							<strong className="mr-1.5 text-xl tabular-nums">
								{pendingVerificationCount}
							</strong>{" "}
							catatan transaksi
						</p>
					</div>
					<Link to="/verifikasi" className="ui-button ui-button--secondary">
						Buka verifikasi
						<ChevronRight size={16} aria-hidden="true" />
					</Link>
				</section>
			)}
			<section aria-labelledby="quick-actions" className="grid gap-3">
				<h2 id="quick-actions" className="font-semibold">
					Akses cepat
				</h2>
				<div className="home-shortcuts">
					{shortcuts.map(({ to, title, description, icon: Icon }) => (
						<Link key={to} to={to} className="ui-panel home-shortcut">
							<span className="home-shortcut-icon">
								<Icon size={19} aria-hidden="true" />
							</span>
							<span className="min-w-0">
								<strong className="block text-sm">{title}</strong>
								<span className="mt-1 block text-meta text-muted">
									{description}
								</span>
							</span>
							<ChevronRight
								size={17}
								className="home-shortcut-chevron"
								aria-hidden="true"
							/>
						</Link>
					))}
				</div>
			</section>
			{supervisor && (
				<section aria-labelledby="tree-progress" className="grid gap-3">
					<h2 id="tree-progress" className="font-semibold">
						Kelengkapan pendataan
					</h2>
					<div className="home-shortcuts">
						{blocks.map((block) => (
							<Link
								key={block.id}
								to="/blok/$blockId"
								params={{ blockId: block.id }}
								className="ui-panel block-progress"
							>
								<strong className="text-sm">{block.name}</strong>
								<span className="text-sm tabular-nums text-muted">
									{block.recordedCount} dari {block.totalTrees} pohon didata
								</span>
								<progress
									value={block.recordedCount}
									max={Math.max(1, block.totalTrees)}
									aria-label={`Kelengkapan pendataan ${block.name}`}
								/>
							</Link>
						))}
					</div>
				</section>
			)}
		</WorkspaceShell>
	);
}
