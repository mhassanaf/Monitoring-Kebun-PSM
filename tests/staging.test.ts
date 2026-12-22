import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "#/db";
import { isSimulationAuthAllowed } from "#/db/runtime";
import { createSeedState } from "#/db/seed-data";
import { validateAuthConfig } from "#/lib/auth-config";
import { calculateFarmLoss } from "#/server/services/loss-report";
import { scopeTransactions } from "#/server/services/store";

afterEach(() => vi.unstubAllEnvs());

describe("Staging configuration", () => {
	it.each([
		"production",
		"staging",
		"",
	])("disables local mode when NODE_ENV=%s", (env) => {
		vi.stubEnv("NODE_ENV", env);
		vi.stubEnv("PSM_ENABLE_DEMO", "true");
		vi.stubEnv("PSM_ENABLE_LOCAL_STORE", "true");
		vi.stubEnv("DATABASE_URL", "");
		expect(isSimulationAuthAllowed()).toBe(false);
		expect(() => getDb()).toThrow("DATABASE_URL");
	});
	it("requires an explicit demo opt-in and rejects overrides in staging", () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("PSM_ENV", "local");
		vi.stubEnv("PSM_ENABLE_DEMO", "");
		expect(isSimulationAuthAllowed()).toBe(false);
		vi.stubEnv("PSM_ENABLE_DEMO", "true");
		expect(isSimulationAuthAllowed()).toBe(true);
		vi.stubEnv("PSM_ENV", "staging");
		expect(isSimulationAuthAllowed()).toBe(false);
	});
});

it("hides empty and mixed-farm invoices and their payments from both farms", () => {
	const state = createSeedState();
	const invoice = state.sales[0];
	const line = state.saleItems.find((i) => i.saleId === invoice.id)!;
	const foreign = {
		...state.stockBatches[0],
		id: "foreign",
		farmId: state.farms[1].id,
	};
	state.stockBatches.push(foreign);
	state.saleItems.push({ ...line, id: "mixed-line", stockBatchId: foreign.id });
	state.sales.push({ ...invoice, id: "empty" });
	state.payments.push({ ...state.payments[0], saleId: invoice.id });
	for (const farm of state.farms) {
		const scoped = scopeTransactions(state, farm.id);
		expect(scoped.sales.map((s) => s.id)).not.toContain(invoice.id);
		expect(scoped.sales.map((s) => s.id)).not.toContain("empty");
		expect(scoped.payments.some((p) => p.saleId === invoice.id)).toBe(false);
	}
});

it("rejects staging without Keycloak even when demo mode is enabled", () => {
	vi.stubEnv("PSM_ENV", "staging");
	vi.stubEnv("PSM_ENABLE_DEMO", "true");
	vi.stubEnv("DATABASE_URL", "postgresql://localhost/unused");
	vi.stubEnv("KEYCLOAK_ISSUER", "");
	expect(validateAuthConfig).toThrow("Keycloak");
});

it("accounts separately for pending receipts and direct sales when calculating loss", () => {
	const state = createSeedState();
	const batch = state.stockBatches[0];
	const shipment = {
		...state.shipmentItems[0],
		stockBatchId: batch.id,
		sentKg: 8,
		receivedKg: null,
	};
	const sale = { ...state.sales[0], shipmentId: null };
	const report = calculateFarmLoss({
		...state,
		stockBatches: [batch],
		shipmentItems: [shipment],
		sales: [sale],
		saleItems: [
			{
				...state.saleItems[0],
				saleId: sale.id,
				stockBatchId: batch.id,
				weightKg: 4,
			},
		],
		farmId: batch.farmId,
		closedOnly: false,
		month: "all",
	});
	expect(report.batchRows[0]).toMatchObject({
		sentKg: 8,
		receivedKg: 0,
		soldKg: 4,
		deliveryLossKg: 0,
		shopLossKg: 0,
	});
	expect(report.stages.find((row) => row.key === "pengiriman")?.lossKg).toBe(0);
});
