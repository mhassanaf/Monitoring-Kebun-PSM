import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export const initializeTheme =
	'try{const theme=localStorage.getItem("psm-theme");if(theme==="dark"||theme==="light")document.documentElement.dataset.theme=theme}catch{}';

export function WorkspaceThemeToggle() {
	const [dark, setDark] = useState(false);
	useEffect(() => {
		const sync = () =>
			setDark(
				getComputedStyle(document.documentElement).colorScheme === "dark",
			);
		const scheme = window.matchMedia("(prefers-color-scheme: dark)");
		const onStorage = (event: StorageEvent) => {
			if (event.key !== "psm-theme" && event.key !== null) return;
			const theme = event.newValue;
			if (theme === "dark" || theme === "light")
				document.documentElement.dataset.theme = theme;
			else delete document.documentElement.dataset.theme;
			sync();
		};
		sync();
		scheme.addEventListener("change", sync);
		window.addEventListener("storage", onStorage);
		return () => {
			scheme.removeEventListener("change", sync);
			window.removeEventListener("storage", onStorage);
		};
	}, []);
	const Icon = dark ? Sun : Moon;
	const label = dark ? "Gunakan tema terang" : "Gunakan tema gelap";
	return (
		<button
			type="button"
			className="workspace-theme"
			aria-label={label}
			title={label}
			onClick={() => {
				const theme = dark ? "light" : "dark";
				document.documentElement.dataset.theme = theme;
				try {
					localStorage.setItem("psm-theme", theme);
				} catch {
					/* The current tab still uses the selected theme. */
				}
				setDark(!dark);
			}}
		>
			<Icon size={16} aria-hidden="true" />
		</button>
	);
}
