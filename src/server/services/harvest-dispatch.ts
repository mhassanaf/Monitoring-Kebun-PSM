import type { HarvestDispatchRow, PsmDatabaseState } from "#/db/types";

const dateKey = (farmId: string, date: string) => `${farmId}/${date}`;

function legacyDays(state: PsmDatabaseState) {
	const days = new Map<
		string,
		{ cutoff: string; fruitCount: number; weightKg: number }
	>();
	for (const batch of state.stockBatches) {
		if (batch.harvestDispatchId) continue;
		const key = dateKey(batch.farmId, batch.harvestedOn);
		const day = days.get(key) ?? { cutoff: "", fruitCount: 0, weightKg: 0 };
		if (batch.recordedAt > day.cutoff) day.cutoff = batch.recordedAt;
		day.fruitCount += batch.fruitCount + (batch.intakeLoss?.fruitCount ?? 0);
		day.weightKg += batch.weightKg + (batch.intakeLoss?.weightKg ?? 0);
		days.set(key, day);
	}
	return days;
}

function harvestEntries(state: PsmDatabaseState) {
	const blocks = new Map(state.blocks.map((block) => [block.id, block]));
	const trees = new Map(state.trees.map((tree) => [tree.id, tree]));
	return state.phaseRecords.flatMap((phase) => {
		const tree = trees.get(phase.treeId);
		const block = tree && blocks.get(tree.blockId);
		if (
			!tree ||
			!block ||
			phase.phase !== "harvest" ||
			phase.harvestDispatchId ||
			phase.fruitCount == null ||
			phase.fruitCount <= 0 ||
			phase.weightKg == null ||
			phase.weightKg <= 0
		)
			return [];
		return [
			{
				id: phase.id,
				farmId: block.farmId,
				treeCode: tree.code,
				blockName: block.name,
				date: phase.occurredOn,
				recordedAt: phase.recordedAt,
				fruitCount: phase.fruitCount,
				weightKg: phase.weightKg,
			},
		];
	});
}

export function pendingHarvestEntries(state: PsmDatabaseState, farmId: string) {
	const days = legacyDays(state);
	return harvestEntries(state).filter(
		(entry) =>
			entry.farmId === farmId &&
			entry.recordedAt > (days.get(dateKey(farmId, entry.date))?.cutoff ?? ""),
	);
}

type ReadyIntake = Pick<
	HarvestDispatchRow,
	| "id"
	| "code"
	| "farmId"
	| "harvestedOn"
	| "fruitCount"
	| "weightKg"
	| "legacy"
>;

export function readyHarvestIntakes(
	state: PsmDatabaseState,
	farmIds: ReadonlySet<string>,
) {
	const dispatches = state.harvestDispatches ?? [];
	const open: ReadyIntake[] = dispatches.filter(
		(dispatch) => farmIds.has(dispatch.farmId) && !dispatch.receipt,
	);
	const alreadyReceived = new Set(
		dispatches
			.filter((dispatch) => dispatch.legacy)
			.map((dispatch) => dateKey(dispatch.farmId, dispatch.harvestedOn)),
	);
	const days = legacyDays(state);
	const historical = new Map<string, ReadyIntake>();
	for (const entry of harvestEntries(state)) {
		const key = dateKey(entry.farmId, entry.date);
		const day = days.get(key);
		if (
			!farmIds.has(entry.farmId) ||
			!day ||
			entry.recordedAt > day.cutoff ||
			alreadyReceived.has(key)
		)
			continue;
		const lot = historical.get(key) ?? {
			id: key,
			code: "",
			farmId: entry.farmId,
			harvestedOn: entry.date,
			legacy: true,
			fruitCount: -day.fruitCount,
			weightKg: -day.weightKg,
		};
		lot.fruitCount += entry.fruitCount;
		lot.weightKg += entry.weightKg;
		historical.set(key, lot);
	}
	for (const lot of historical.values()) {
		lot.weightKg = Math.round(lot.weightKg * 100) / 100;
		if (lot.fruitCount <= 0 || lot.weightKg <= 0) continue;
		const farm = state.farms.find((farm) => farm.id === lot.farmId);
		lot.code = [farm?.code, lot.harvestedOn].join("-");
		open.push(lot);
	}
	return open.sort(
		(a, b) =>
			b.harvestedOn.localeCompare(a.harvestedOn) ||
			a.code.localeCompare(b.code),
	);
}
