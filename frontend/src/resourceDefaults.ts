import type { Catalog } from "./schemas.ts";

export function initialResources(catalog: Catalog, eggUuid: string | null) {
	const defaults =
		catalog.eggs.find((egg) => egg.uuid === eggUuid)?.resource_defaults ??
		catalog.per_server;
	const limits = catalog.per_server;
	return {
		cpu: Math.max(
			limits.cpu_min,
			Math.min(defaults.cpu_default, limits.cpu_max, catalog.remaining.cpu),
		),
		memory: Math.max(
			limits.memory_min_mib,
			Math.min(
				defaults.memory_default_mib,
				limits.memory_max_mib,
				catalog.remaining.memory_mib,
			),
		),
	};
}

export function resourcesValid(
	catalog: Catalog,
	cpu: number,
	memory: number,
): boolean {
	return (
		Number.isInteger(cpu) &&
		cpu >= catalog.per_server.cpu_min &&
		cpu <= Math.min(catalog.per_server.cpu_max, catalog.remaining.cpu) &&
		Number.isInteger(memory) &&
		memory >= catalog.per_server.memory_min_mib &&
		memory <=
			Math.min(catalog.per_server.memory_max_mib, catalog.remaining.memory_mib)
	);
}

export function resourceSliderMin(
	configuredMin: number,
	floor: number,
	value: number,
): number {
	return Math.max(configuredMin, Math.min(floor, value));
}
