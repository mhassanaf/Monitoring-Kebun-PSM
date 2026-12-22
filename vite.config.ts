import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { config as loadServerEnv } from "dotenv";
import { defineConfig } from "vite";

const config = defineConfig(({ command, mode }) => {
	if (command === "serve" && mode === "development")
		loadServerEnv({ path: [".env.local", ".env"], quiet: true });
	return {
		resolve: { tsconfigPaths: true },
		plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
	};
});

export default config;
