import { TanStackDevtools } from "@tanstack/react-devtools";
import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { WorkspaceSidebarProvider } from "#/components/layout/WorkspaceSidebar";
import { initializeTheme } from "#/components/layout/WorkspaceTheme";

import appCss from "../styles.css?url";

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{
				charSet: "utf-8",
			},
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1, viewport-fit=cover",
			},
			{
				title: "Pencatatan Kebun PSM",
			},
		],
		links: [
			{
				rel: "stylesheet",
				href: appCss,
			},
		],
	}),
	shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
	return (
		<html lang="id" suppressHydrationWarning>
			<head>
				<script>{initializeTheme}</script>
				<HeadContent />
			</head>
			<body className="bg-canvas text-ink font-sans antialiased [overflow-wrap:anywhere]">
				<WorkspaceSidebarProvider>{children}</WorkspaceSidebarProvider>
				{import.meta.env.DEV &&
					import.meta.env.VITE_PSM_DEVTOOLS === "true" && (
						<TanStackDevtools
							config={{
								position: "bottom-right",
							}}
							plugins={[
								{
									name: "Tanstack Router",
									render: <TanStackRouterDevtoolsPanel />,
								},
							]}
						/>
					)}
				<Scripts />
			</body>
		</html>
	);
}
