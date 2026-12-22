import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { DataCard, DataTable } from "#/components/features/DataTable";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceShell } from "#/components/layout/WorkspaceShell";
import type { FarmRole } from "#/db/types";
import { ROLE_LABELS } from "#/lib/glossary";
import { upsertAssignmentSchema } from "#/lib/validation/schemas";
import { getSessionFn } from "#/server/functions/auth";
import {
	deleteAssignmentFn,
	getAssignmentsFn,
	toggleUserActiveFn,
	upsertAssignmentFn,
} from "#/server/functions/farm-management";

export const Route = createFileRoute("/admin/penugasan")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		if (!session.isAdmin) throw redirect({ to: "/" });
		return await getAssignmentsFn();
	},
	component: AdminAssignmentsPage,
});

type AssignableRole = Exclude<FarmRole, "dtds">;
const ROLES: AssignableRole[] = [
	"field_officer",
	"recording_officer",
	"supervisor",
	"management",
];

function AdminAssignmentsPage() {
	const { session, users, farms, assignments } = Route.useLoaderData();
	const router = useRouter();

	const [userId, setUserId] = useState(users[0]?.id ?? "");
	const [farmId, setFarmId] = useState(farms[0]?.id ?? "");
	const [role, setRole] = useState<AssignableRole>("field_officer");
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState("");
	const [busy, setBusy] = useState(false);

	const userMap = new Map(users.map((u) => [u.id, u]));
	const farmMap = new Map(farms.map((f) => [f.id, f]));

	const handleUpsert = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setNotice("");
		const parsed = upsertAssignmentSchema.safeParse({ userId, farmId, role });
		if (!parsed.success) {
			setError(
				parsed.error.issues[0]?.message ?? "Data penugasan belum valid.",
			);
			return;
		}
		setBusy(true);
		try {
			await upsertAssignmentFn({ data: parsed.data });
			await router.invalidate();
			setNotice("Penugasan tersimpan.");
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal menyimpan penugasan.",
			);
		} finally {
			setBusy(false);
		}
	};

	const handleDelete = async (id: string) => {
		setError(null);
		setNotice("");
		setBusy(true);
		try {
			await deleteAssignmentFn({ data: { id } });
			await router.invalidate();
			setNotice("Penugasan dihapus.");
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal menghapus penugasan.",
			);
		} finally {
			setBusy(false);
		}
	};

	const handleToggleActive = async (targetUserId: string, nextVal: boolean) => {
		setError(null);
		setNotice("");
		setBusy(true);
		try {
			await toggleUserActiveFn({
				data: { userId: targetUserId, isActive: nextVal },
			});
			await router.invalidate();
			setNotice("Status akun diperbarui.");
		} catch (err) {
			setError(
				err instanceof Error ? err.message : "Gagal mengubah status akun.",
			);
		} finally {
			setBusy(false);
		}
	};

	const accountRows = users.map((user) => ({
		id: user.id,
		name: user.name,
		email: user.email,
		status: (
			<span
				key="status"
				className={
					user.isActive ? "ui-status ui-status--positive" : "ui-status"
				}
			>
				{user.isActive ? "Aktif" : "Nonaktif"}
			</span>
		),
		action: (
			<button
				key="action"
				type="button"
				className="ui-button ui-button--secondary"
				disabled={busy || user.id === session.user.id}
				onClick={() => void handleToggleActive(user.id, !user.isActive)}
			>
				{user.isActive ? "Nonaktifkan" : "Aktifkan"}
			</button>
		),
	}));
	const assignmentRows = assignments.map((assignment) => ({
		id: assignment.id,
		name: userMap.get(assignment.userId)?.name ?? assignment.userId,
		farm: farmMap.get(assignment.farmId)?.name ?? assignment.farmId,
		role: ROLE_LABELS[assignment.role],
		action: (
			<button
				key="action"
				type="button"
				className="ui-button ui-button--secondary text-error"
				disabled={busy}
				onClick={() => void handleDelete(assignment.id)}
			>
				Hapus
			</button>
		),
	}));

	return (
		<WorkspaceShell
			title="Penugasan pengguna"
			subtitle="Atur akses karyawan dan perannya di setiap kebun."
			actions={
				<Link
					to="/admin/audit-log"
					search={{ entity: "admin_access" }}
					className="ui-button ui-button--secondary"
				>
					Riwayat akses
				</Link>
			}
		>
			<FormErrorBox message={error} />
			<output
				className={notice ? "ui-status ui-status--positive w-fit" : "sr-only"}
			>
				{notice}
			</output>

			<section
				className="ui-panel admin-assignment-panel"
				aria-labelledby="admin-assignment-form"
			>
				<h2
					id="admin-assignment-form"
					className="font-semibold"
				>
					Tetapkan atau Ubah Peran per Kebun
				</h2>
				<form onSubmit={handleUpsert} className="admin-assignment-form">
					<label className="ui-field">
						Karyawan
						<select
							id="assign-user"
							value={userId}
							onChange={(e) => setUserId(e.target.value)}
							className="ui-input"
						>
							{users.map((u) => (
								<option key={u.id} value={u.id}>
									{u.name} ({u.email})
								</option>
							))}
						</select>
					</label>
					<label className="ui-field">
						Kebun
						<select
							id="assign-farm"
							value={farmId}
							onChange={(e) => setFarmId(e.target.value)}
							className="ui-input"
						>
							{farms.map((f) => (
								<option key={f.id} value={f.id}>
									{f.name}
								</option>
							))}
						</select>
					</label>
					<label className="ui-field">
						Peran
						<select
							id="assign-role"
							value={role}
							onChange={(e) => setRole(e.target.value as AssignableRole)}
							className="ui-input"
						>
							{ROLES.map((r) => (
								<option key={r} value={r}>
									{ROLE_LABELS[r]}
								</option>
							))}
						</select>
					</label>
					<button
						type="submit"
						disabled={busy}
						className="ui-button ui-button--primary w-full"
					>
						Simpan Penugasan
					</button>
				</form>
			</section>

			<section className="space-y-3" aria-labelledby="admin-accounts">
				<h2 id="admin-accounts" className="font-semibold">
					Akun karyawan
				</h2>
				<DataTable
					caption="Akun karyawan"
					columns={["Nama", "Email", "Status", "Aksi"].map((label) => ({
						label,
					}))}
					mobileCards={accountRows.map((row) => (
						<DataCard
							key={row.id}
							title={row.name}
							subtitle={row.email}
							action={row.action}
							note={row.status}
						/>
					))}
					rows={accountRows.map((row) => ({
						id: row.id,
						cells: [row.name, row.email, row.status, row.action],
					}))}
				/>
			</section>
			<section className="space-y-3" aria-labelledby="admin-assignments">
				<h2 id="admin-assignments" className="font-semibold">
					Penugasan per kebun{" "}
					<span className="text-sm font-normal text-muted">
						({assignments.length})
					</span>
				</h2>
				<DataTable
					caption="Penugasan per kebun"
					columns={["Karyawan", "Kebun", "Peran", "Aksi"].map((label) => ({
						label,
					}))}
					mobileCards={assignmentRows.map((row) => (
						<DataCard
							key={row.id}
							title={row.name}
							subtitle={row.farm}
							action={row.action}
							note={row.role}
						/>
					))}
					rows={assignmentRows.map((row) => ({
						id: row.id,
						cells: [row.name, row.farm, row.role, row.action],
					}))}
				/>
			</section>
		</WorkspaceShell>
	);
}
