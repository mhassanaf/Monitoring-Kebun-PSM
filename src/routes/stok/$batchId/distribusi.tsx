import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/stok/$batchId/distribusi")({
	beforeLoad: ({ params }) => {
		throw redirect({
			to: "/distribusi/catat",
			search: { batchId: params.batchId },
		});
	},
});
