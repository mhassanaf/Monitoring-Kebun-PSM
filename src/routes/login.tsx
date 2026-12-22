import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { ArrowRight, Sprout } from "lucide-react";
import { useEffect, useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { WorkspaceThemeToggle } from "#/components/layout/WorkspaceTheme";
import { authClient } from "#/lib/auth-client";
import {
	KEYCLOAK_ACCESS_DENIED,
	KEYCLOAK_ACCESS_UNAVAILABLE,
} from "#/lib/auth-config";
import { ROLE_LABELS } from "#/lib/glossary";
import { treeReturnPath } from "#/lib/tree-link";
import {
	getAuthConfigFn,
	getSessionFn,
	listDemoAccountsFn,
	loginDemoFn,
} from "#/server/functions/auth";

export const Route = createFileRoute("/login")({
	validateSearch: (search): { next?: string; error?: string } => ({
		next: treeReturnPath(search.next),
		error: typeof search.error === "string" ? search.error : undefined,
	}),
	loaderDeps: ({ search }) => ({ next: search.next }),
	loader: async ({ deps }) => {
		const session = await getSessionFn();
		if (session) {
			if (deps.next) throw redirect({ href: deps.next, reloadDocument: true });
			throw redirect({ to: "/" });
		}
		const [authConfig, accounts] = await Promise.all([
			getAuthConfigFn(),
			listDemoAccountsFn(),
		]);
		return { authConfig, accounts };
	},
	component: LoginPage,
});

function LoginPage() {
	const { authConfig, accounts } = Route.useLoaderData();
	const router = useRouter();
	const { next, error: callbackError } = Route.useSearch();
	const [showAccounts, setShowAccounts] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [ready, setReady] = useState(false);
	useEffect(() => setReady(true), []);
	const ssoError = authConfig.accessError ?? callbackError;
	let loginNotice: string | null = null;
	if (ssoError === KEYCLOAK_ACCESS_DENIED) {
		loginNotice =
			"Akun ini belum memiliki akses ke Kebun PSM. Hubungi tim IT, lalu masuk kembali.";
	} else if (ssoError === KEYCLOAK_ACCESS_UNAVAILABLE) {
		loginNotice =
			"Akses akun belum bisa diperiksa. Coba masuk kembali atau hubungi tim IT.";
	} else if (authConfig.deactivatedNotice) {
		loginNotice = "Akun karyawan Anda sedang dinonaktifkan oleh admin.";
	} else if (callbackError) {
		loginNotice = "Gagal masuk melalui SSO Keycloak. Silakan coba kembali.";
	}

	const handleKeycloakLogin = async () => {
		setError(null);
		setLoading(true);
		try {
			const res = await authClient.signIn.social({
				provider: "keycloak",
				callbackURL: next ?? "/",
				errorCallbackURL: next
					? `/login?${new URLSearchParams({ next })}`
					: "/login",
			});
			if (res.error) {
				setError(res.error.message ?? "Gagal menghubungkan ke SSO Keycloak.");
				setLoading(false);
			}
		} catch (err) {
			setError(
				err instanceof Error
					? err.message
					: "Gagal menghubungkan ke SSO Keycloak.",
			);
			setLoading(false);
		}
	};

	const handleDemoLogin = async (userId: string) => {
		setError(null);
		setLoading(true);
		try {
			const ctx = await loginDemoFn({ data: { userId } });
			if (ctx && next) {
				window.location.assign(next);
			} else if (ctx && ctx.assignments.length > 1 && !ctx.activeFarm) {
				await router.navigate({ to: "/pilih-kebun" });
			} else {
				await router.navigate({ to: "/" });
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : "Gagal masuk.");
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className="login-layout">
			<main className="ui-panel login-card">
				<div className="flex items-center justify-between gap-3">
					<nav aria-label="Lokasi halaman" className="text-meta text-muted">
						<span aria-current="page">Masuk</span>
					</nav>
					<WorkspaceThemeToggle />
				</div>
				<div className="login-brand">
					<Sprout size={25} aria-hidden="true" />
				</div>
				<h1>Pencatatan Kebun PSM</h1>

				<div className="mt-6 flex flex-col gap-3">
					<button
						type="button"
						disabled={
							!ready ||
							loading ||
							(!authConfig.keycloakEnabled && !authConfig.simulationAllowed)
						}
						onClick={() => {
							if (authConfig.keycloakEnabled) {
								void handleKeycloakLogin();
							} else {
								setShowAccounts((prev) => !prev);
							}
						}}
						className="ui-button ui-button--primary w-full"
						aria-expanded={
							authConfig.keycloakEnabled ? undefined : showAccounts
						}
						aria-controls={
							!authConfig.keycloakEnabled && showAccounts
								? "login-demo-accounts"
								: undefined
						}
					>
						{loading
							? "Memproses…"
							: authConfig.keycloakEnabled
								? "Masuk dengan akun organisasi"
								: showAccounts
									? "Sembunyikan akun simulasi"
									: "Pilih akun simulasi"}
						<ArrowRight size={17} aria-hidden="true" />
					</button>

					{authConfig.keycloakEnabled && authConfig.simulationAllowed && (
						<button
							type="button"
							disabled={loading}
							onClick={() => setShowAccounts((prev) => !prev)}
							aria-expanded={showAccounts}
							aria-controls={showAccounts ? "login-demo-accounts" : undefined}
							className="ui-button ui-button--secondary"
						>
							{showAccounts
								? "Sembunyikan mode simulasi lokal"
								: "Atau masuk dengan mode simulasi lokal"}
						</button>
					)}

					<FormErrorBox
						message={
							error ??
							loginNotice ??
							(!authConfig.keycloakEnabled && !authConfig.simulationAllowed
								? "Hubungi admin untuk konfigurasi SSO."
								: null)
						}
					/>

					{showAccounts && (
						<div id="login-demo-accounts" className="grid gap-2">
							{accounts.map((acc) => (
								<button
									key={acc.id}
									type="button"
									disabled={loading || !acc.isActive}
									onClick={() => void handleDemoLogin(acc.id)}
									className="login-account"
								>
									<div className="min-w-0">
										<p className="text-sm font-semibold text-ink">{acc.name}</p>
										<p className="text-meta text-muted">{acc.email}</p>
									</div>
									<span className="ui-status">{ROLE_LABELS[acc.role]}</span>
								</button>
							))}
						</div>
					)}
				</div>
				{authConfig.keycloakEnabled && (
					<footer className="mt-6 border-t border-border pt-4">
						<p className="text-sm text-muted">
							Akun karyawan dikelola lewat HRMS
						</p>
					</footer>
				)}
			</main>
		</div>
	);
}
