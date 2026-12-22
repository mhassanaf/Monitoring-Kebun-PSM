import { createFileRoute } from "@tanstack/react-router";
import { openScannedTree } from "#/server/services/tree-scan";

export const Route = createFileRoute("/p/$code")({
	server: { handlers: { GET: ({ params }) => openScannedTree(params.code) } },
});
