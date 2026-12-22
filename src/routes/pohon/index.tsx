import { createFileRoute, redirect } from "@tanstack/react-router";
import { TreeHomeView } from "#/components/features/TreeHomeView";
import { getSessionFn } from "#/server/functions/auth";
import { getTreeHomeFn } from "#/server/functions/trees";

export const Route = createFileRoute("/pohon/")({
	loader: async () => {
		const session = await getSessionFn();
		if (!session) throw redirect({ to: "/login" });
		const data = await getTreeHomeFn();
		return data;
	},
	component: TreeIndexPage,
});

function TreeIndexPage() {
	const data = Route.useLoaderData();
	return (
		<TreeHomeView
			farmName={data.session.activeFarm?.name ?? "-"}
			recordedTodayCount={data.recordedTodayCount}
			totalTrees={data.totalTrees}
			blocks={data.blocks}
			title="Pohon"
			canCreateDispatch={
				data.session.isAdmin ||
				data.session.activeRole === "field_officer" ||
				data.session.activeRole === "recording_officer"
			}
		/>
	);
}
