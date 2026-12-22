import { Link, useLocation } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { ReactElement } from "react";

interface BreadcrumbData {
	block?: { id: string; name: string } | null;
	tree?: { id: string; code: string };
}

const ancestorOptions = { exact: true };

export function WorkspaceBreadcrumbs({
	title,
	data,
}: {
	title: string;
	data?: BreadcrumbData;
}) {
	const path = useLocation({ select: (location) => location.pathname });
	const [, area, segment, child] = path.split("/");
	const parents: ReactElement[] = [];
	switch (area) {
		case "pohon":
		case "blok":
			if (segment || area === "blok")
				parents.push(
					<Link key="trees" to="/pohon" activeOptions={ancestorOptions}>
						<span>Pohon</span>
					</Link>,
				);
			if (data?.tree && data.block)
				parents.push(
					<Link
						key="block"
						to="/blok/$blockId"
						params={{ blockId: data.block.id }}
						activeOptions={ancestorOptions}
					>
						<span title={data.block.name}>{data.block.name}</span>
					</Link>,
				);
			if (data?.tree && child)
				parents.push(
					<Link
						key="tree"
						to="/pohon/$treeId"
						params={{ treeId: data.tree.id }}
						activeOptions={ancestorOptions}
					>
						<span title={data.tree.code}>{data.tree.code}</span>
					</Link>,
				);
			break;
		case "stok":
			if (segment)
				parents.push(
					<Link key="stock" to="/stok" activeOptions={ancestorOptions}>
						<span>Stok</span>
					</Link>,
				);
			break;
		case "distribusi":
			if (segment)
				parents.push(
					<Link
						key="distribution"
						to="/distribusi"
						activeOptions={ancestorOptions}
					>
						<span>Distribusi</span>
					</Link>,
				);
			break;
		case "penjualan":
			if (segment)
				parents.push(
					<Link key="payment" to="/penjualan" activeOptions={ancestorOptions}>
						<span>Pembayaran</span>
					</Link>,
				);
			break;
		case "verifikasi":
			if (segment)
				parents.push(
					<Link
						key="verification"
						to="/verifikasi"
						activeOptions={ancestorOptions}
					>
						<span>Verifikasi</span>
					</Link>,
				);
			break;
		case "admin":
			if (segment === "penugasan" && child)
				parents.push(
					<Link
						key="assignments"
						to="/admin/penugasan"
						activeOptions={ancestorOptions}
					>
						<span>Penugasan</span>
					</Link>,
				);
			break;
		case "kelola":
			if (segment === "label")
				parents.push(
					<Link key="farm" to="/kelola/kebun" activeOptions={ancestorOptions}>
						<span>Kebun dan label</span>
					</Link>,
				);
			break;
	}
	if (!parents.length) return null;

	return (
		<nav className="workspace-breadcrumbs no-print" aria-label="Lokasi halaman">
			<ol>
				{parents.map((crumb) => (
					<li key={crumb.key}>
						{crumb}
						<ChevronRight size={14} aria-hidden="true" />
					</li>
				))}
				<li
					className="workspace-breadcrumb-current"
					aria-current="page"
					title={title}
				>
					{title}
				</li>
			</ol>
		</nav>
	);
}
