import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/stok/distribusi")({
	validateSearch: z.object({
		batchId: z.string().max(100).optional().catch(undefined),
	}),
	beforeLoad: ({ search }) => {
		throw redirect({ to: "/distribusi/catat", search });
	},
});
