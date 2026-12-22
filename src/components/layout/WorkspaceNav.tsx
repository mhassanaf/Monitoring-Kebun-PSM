import { Link, useLocation } from "@tanstack/react-router";
import {
	ChartColumn,
	ClipboardCheck,
	History,
	House,
	ReceiptText,
	Settings2,
	Sprout,
	Trees,
	Truck,
	Users,
	Warehouse,
} from "lucide-react";
import type { AppRole } from "#/db/types";
import { WORKSPACE_NAV_ID } from "./WorkspaceSidebar";

export function managementLinks(role?: AppRole | null) {
	const links = [
		{
			to: "/kelola/kebun",
			label: "Kebun dan label",
			icon: Sprout,
			show:
				role === "admin" ||
				role === "recording_officer" ||
				role === "supervisor",
		},
		{
			to: "/verifikasi",
			label: "Verifikasi",
			icon: ClipboardCheck,
			show: role === "admin" || role === "supervisor",
		},
		{
			to: "/kelola/master-data",
			label: "Master data",
			icon: Settings2,
			show: role === "admin" || role === "supervisor",
		},
		{
			to: "/admin/penugasan",
			label: "Penugasan",
			icon: Users,
			show: role === "admin",
		},
		{
			to: "/admin/audit-log",
			label: "Audit Log",
			icon: History,
			show: role === "admin",
		},
		{
			to: "/rekap",
			label: "Rekap",
			icon: ChartColumn,
			show: role === "admin" || role === "supervisor",
			mobileOnly: true,
		},
	] as const;
	return links.filter((link) => link.show);
}

export function WorkspaceNav({ role }: { role?: AppRole | null }) {
	const pathname = useLocation({ select: (location) => location.pathname });
	const chain =
		role === "admin" || role === "recording_officer" || role === "supervisor";
	const extra = managementLinks(role);
	const links = [
		{
			to: "/",
			label: "Beranda",
			icon: House,
			show: role !== "management",
		},
		{
			to: "/pohon",
			label: "Pohon",
			icon: Trees,
			show: chain || role === "field_officer",
		},
		{ to: "/stok", label: "Stok", icon: Warehouse, show: chain },
		{ to: "/distribusi", label: "Distribusi", icon: Truck, show: chain },
		{ to: "/penjualan", label: "Bayar", icon: ReceiptText, show: chain },
		{
			to: "/rekap",
			label: "Rekap",
			icon: ChartColumn,
			show: role === "admin" || role === "supervisor" || role === "management",
			desktopOnly: chain,
		},
		{
			to: "/pilih-kebun",
			label: "Kebun",
			icon: Sprout,
			show: !role || role === "management",
		},
	] as const;
	return (
		<nav
			id={WORKSPACE_NAV_ID}
			className="workspace-nav no-print"
			aria-label="Navigasi utama"
		>
			<div className="workspace-brand">
				<span className="workspace-brand-icon">
					<Sprout size={16} aria-hidden="true" />
				</span>
				<span>Kebun PSM</span>
			</div>
			{links
				.filter((l) => l.show)
				.map((item) => {
					const { to, label, icon: Icon } = item;
					return (
						<Link
							key={to}
							to={to}
							className={
								"desktopOnly" in item && item.desktopOnly
									? "workspace-nav-desktop"
									: undefined
							}
							activeOptions={{ exact: to === "/" }}
							activeProps={{ "aria-current": "page" }}
							aria-current={
								to === "/pohon" && pathname.startsWith("/blok/")
									? "page"
									: undefined
							}
						>
							<Icon size={20} aria-hidden="true" />
							{label}
						</Link>
					);
				})}
			{extra.length > 0 && (
				<div className="workspace-management">
					{extra
						.filter((link) => !("mobileOnly" in link))
						.map(({ to, label, icon: Icon }) => (
							<Link
								key={to}
								to={to}
								activeProps={{ "aria-current": "page" }}
								aria-current={
									to === "/kelola/kebun" && pathname.startsWith("/kelola/label")
										? "page"
										: undefined
								}
							>
								<Icon size={19} aria-hidden="true" />
								{label}
							</Link>
						))}
				</div>
			)}
		</nav>
	);
}
