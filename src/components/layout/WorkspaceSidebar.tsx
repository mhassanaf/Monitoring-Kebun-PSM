import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { createContext, type ReactNode, useContext, useState } from "react";

export const WORKSPACE_NAV_ID = "workspace-navigation";

const SidebarContext = createContext({
	isOpen: true,
	toggle: () => {},
});

export function WorkspaceSidebarProvider({
	children,
}: {
	children: ReactNode;
}) {
	const [isOpen, setIsOpen] = useState(true);

	return (
		<SidebarContext.Provider
			value={{ isOpen, toggle: () => setIsOpen((open) => !open) }}
		>
			{children}
		</SidebarContext.Provider>
	);
}

export function useWorkspaceSidebar() {
	return useContext(SidebarContext);
}

export function WorkspaceSidebarToggle() {
	const { isOpen, toggle } = useWorkspaceSidebar();
	const label = isOpen ? "Tutup sidebar" : "Buka sidebar";

	return (
		<button
			type="button"
			className="workspace-sidebar-toggle no-print"
			aria-controls={WORKSPACE_NAV_ID}
			aria-expanded={isOpen}
			aria-label={label}
			title={label}
			onClick={toggle}
		>
			<span className="workspace-sidebar-icons" aria-hidden="true">
				<PanelLeftClose size={18} className="workspace-sidebar-icon-close" />
				<PanelLeftOpen size={18} className="workspace-sidebar-icon-open" />
			</span>
		</button>
	);
}
