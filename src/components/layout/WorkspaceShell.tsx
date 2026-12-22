import { Menu } from "@base-ui/react/menu";
import { Link, useMatches } from "@tanstack/react-router";
import { ChevronDown, LogOut, Sprout, UserRound } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { FormErrorBox } from "#/components/features/FormErrorBox";
import { ROLE_LABELS } from "#/lib/glossary";
import { logoutFn } from "#/server/functions/auth";
import type { SessionContext } from "#/server/services/auth-session";
import { WorkspaceBreadcrumbs } from "./WorkspaceBreadcrumbs";
import { managementLinks, WorkspaceNav } from "./WorkspaceNav";
import {
	useWorkspaceSidebar,
	WorkspaceSidebarToggle,
} from "./WorkspaceSidebar";
import { WorkspaceThemeToggle } from "./WorkspaceTheme";

interface WorkspaceShellProps {
	title: string;
	subtitle?: string;
	backTo?: string;
	standalone?: boolean;
	printHeading?: boolean;
	children: ReactNode;
	actions?: ReactNode;
	footer?: ReactNode;
}

export function WorkspaceShell({
	title,
	subtitle,
	standalone = false,
	printHeading = true,
	children,
	actions,
	footer,
}: WorkspaceShellProps) {
	const leaving = useRef(false);
	const [logoutPending, setLogoutPending] = useState(false);
	const [logoutError, setLogoutError] = useState("");
	const { isOpen } = useWorkspaceSidebar();
	const routeData = useMatches().at(-1)?.loaderData as
		| {
				session?: SessionContext;
				homeData?: { session: SessionContext };
				block?: { id: string; name: string };
				tree?: { id: string; code: string };
				sale?: { invoiceNo: string };
		  }
		| undefined;
	const session = routeData?.session ?? routeData?.homeData?.session;
	const role = session?.isAdmin ? "admin" : session?.activeRole;
	const links = managementLinks(role);

	async function handleLogout() {
		if (leaving.current) return;
		leaving.current = true;
		setLogoutPending(true);
		setLogoutError("");
		try {
			const result = await logoutFn();
			window.location.replace(result.redirectUrl ?? "/login");
		} catch {
			leaving.current = false;
			setLogoutPending(false);
			setLogoutError(
				"Keluar belum berhasil. Periksa koneksi lalu pilih Keluar lagi.",
			);
		}
	}

	return (
		<div
			className={standalone ? "workspace workspace--standalone" : "workspace"}
			data-sidebar-open={standalone ? undefined : isOpen}
		>
			<a href="#main-content" className="workspace-skip">
				Lewati ke konten utama
			</a>
			<header className="workspace-topbar no-print">
				<div className="workspace-frame workspace-topbar-inner">
					<div className="workspace-context">
						{!standalone && <WorkspaceSidebarToggle />}
						<div className="workspace-site">
							<Sprout size={18} strokeWidth={1.8} aria-hidden="true" />
							<span>
								{standalone
									? "Kebun PSM"
									: (session?.activeFarm?.name ?? "Kebun PSM")}
							</span>
						</div>
					</div>
					<div className="workspace-tools">
						<WorkspaceThemeToggle />
						{session && (
							<Menu.Root>
								<Menu.Trigger
									className="workspace-account"
									aria-label="Menu akun"
									disabled={logoutPending}
								>
									<span className="workspace-account-icon">
										<UserRound size={15} aria-hidden="true" />
									</span>
									<span className="workspace-account-name">
										{session.user.name}
									</span>
									<ChevronDown
										size={15}
										aria-hidden="true"
										className="ui-popup-chevron"
									/>
								</Menu.Trigger>
								<Menu.Portal>
									<Menu.Positioner
										align="end"
										sideOffset={8}
										className="workspace-menu-position"
									>
										<Menu.Popup className="workspace-menu ui-popup-motion">
											<div className="workspace-menu-profile">
												<strong>{session.user.name}</strong>
												{role && <span>{ROLE_LABELS[role]}</span>}
											</div>
											{!standalone && links.length > 0 && (
												<div className="workspace-menu-mobile">
													{links.map(({ to, label, icon: Icon }) => (
														<Menu.LinkItem
															key={to}
															render={<Link to={to} />}
															closeOnClick
															className="workspace-menu-item"
														>
															<Icon size={17} aria-hidden="true" />
															{label}
														</Menu.LinkItem>
													))}
												</div>
											)}
											{!standalone && (
												<Menu.LinkItem
													render={<Link to="/pilih-kebun" />}
													closeOnClick
													className="workspace-menu-item"
												>
													<Sprout size={17} aria-hidden="true" />
													Ganti kebun
												</Menu.LinkItem>
											)}
											<Menu.Item
												className="workspace-menu-item"
												onClick={() => void handleLogout()}
											>
												<LogOut size={17} aria-hidden="true" />
												Keluar
											</Menu.Item>
										</Menu.Popup>
									</Menu.Positioner>
								</Menu.Portal>
							</Menu.Root>
						)}
					</div>
				</div>
			</header>
			{!standalone && <WorkspaceNav role={role} />}
			<main
				id="main-content"
				tabIndex={-1}
				className="workspace-frame workspace-main"
			>
				{logoutPending && <output>Sedang keluar…</output>}
				<FormErrorBox message={logoutError} focusOnError />
				<WorkspaceBreadcrumbs
					title={routeData?.sale?.invoiceNo ?? title}
					data={routeData}
				/>
				<header
					className={`workspace-page-heading ${printHeading ? "" : "no-print"}`}
				>
					<div>
						<h1>{title}</h1>
						{subtitle && <p>{subtitle}</p>}
					</div>
					{actions && (
						<div className="workspace-page-actions no-print">{actions}</div>
					)}
				</header>
				<div className="workspace-content">{children}</div>
			</main>
			{footer && (
				<div className="workspace-footer no-print">
					<div className="workspace-frame">
						<div className="workspace-footer-actions">{footer}</div>
					</div>
				</div>
			)}
		</div>
	);
}
