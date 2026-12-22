import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import type { FarmRole, JsonPrimitive } from "#/db/types";
import { ROLE_LABELS } from "#/lib/glossary";
import { getSessionFn } from "#/server/functions/auth";
import { getAdminHistoryFn } from "#/server/functions/farm-management";

export const Route = createFileRoute("/admin/penugasan_/riwayat")({
	validateSearch: z.object({
		page: z.coerce.number().int().min(1).max(1000000).catch(1).default(1),
	}),
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		if (!session.isAdmin) throw redirect({ to: "/" });
		return getAdminHistoryFn({ data: deps });
	},
	component: AccessHistory,
});

const timestamp = new Intl.DateTimeFormat("id-ID", {
	dateStyle: "medium",
	timeStyle: "medium",
	timeZone: "Asia/Jakarta",
});

function displayValue(value: JsonPrimitive) {
	if (value === null) return "Tanpa penugasan";
	if (typeof value === "boolean") return value ? "Aktif" : "Nonaktif";
	return ROLE_LABELS[value as FarmRole] ?? String(value);
}

function AccessHistory() {
	const { events, hasMore } = Route.useLoaderData();
	const { page } = Route.useSearch();
	const rows = events.map((event) => ({
		...event,
		time: (
			<time dateTime={event.changedAt}>
				{timestamp.format(new Date(event.changedAt))} WIB
			</time>
		),
		before: displayValue(event.before),
		after: displayValue(event.after),
	}));
	return (
		<WorkspaceShell
			title="Riwayat akses"
			subtitle="Perubahan penugasan kebun, peran, dan status akun. Riwayat terbaru ditampilkan lebih dulu."
		>
			<DataTable
				caption="Riwayat perubahan akses"
				emptyMessage={
					page === 1
						? "Belum ada perubahan akses yang tercatat."
						: "Tidak ada perubahan pada halaman ini."
				}
				columns={[
					"Perubahan",
					"Karyawan",
					"Diubah oleh",
					"Sebelum",
					"Sesudah",
				].map((label) => ({ label }))}
				rows={rows.map((row) => ({
					id: row.id,
					cells: [
						<div key="change">
							{row.reason}
							<div className="text-sm font-normal text-muted">{row.time}</div>
						</div>,
						<div key="target">
							{row.target}
							<div className="text-sm text-muted break-all">{row.email}</div>
							{row.farm && <div>{row.farm}</div>}
						</div>,
						row.actor,
						row.before,
						<strong key="after">{row.after}</strong>,
					],
				}))}
				mobileCards={rows.map((row) => (
					<DataCard
						key={row.id}
						title={row.reason}
						subtitle={
							<>
								{row.time}
								{row.farm && <div>{row.farm}</div>}
							</>
						}
						facts={[
							{
								label: "Karyawan",
								value: (
									<>
										{row.target}
										<div className="break-all">{row.email}</div>
									</>
								),
							},
							{ label: "Diubah oleh", value: row.actor },
							{ label: "Sebelum", value: row.before },
							{ label: "Sesudah", value: row.after },
						]}
					/>
				))}
			/>
			{(page > 1 || hasMore) && (
				<nav
					aria-label="Halaman riwayat akses"
					className="flex flex-wrap items-center gap-3"
				>
					{page > 1 && (
						<Link
							className="ui-button ui-button--secondary"
							to="."
							search={{ page: page - 1 }}
						>
							Sebelumnya
						</Link>
					)}
					<span>Halaman {page}</span>
					{hasMore && (
						<Link
							className="ui-button ui-button--secondary"
							to="."
							search={{ page: page + 1 }}
						>
							Berikutnya
						</Link>
					)}
				</nav>
			)}
		</WorkspaceShell>
	);
}
