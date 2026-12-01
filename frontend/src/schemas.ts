import { z } from "zod";

export const quotaSchema = z.object({
	enabled: z.boolean(),
	max_servers: z.number().int().min(0),
	total_cpu: z.number().int().positive(),
	total_memory_mib: z.number().int().positive(),
});

export const perServerLimitsSchema = z.object({
	cpu_min: z.number().int().positive(),
	cpu_default: z.number().int().positive(),
	cpu_max: z.number().int().positive(),
	memory_min_mib: z.number().int().positive(),
	memory_default_mib: z.number().int().positive(),
	memory_max_mib: z.number().int().positive(),
});

export const eggResourceDefaultsSchema = z.object({
	cpu_default: z.number().int().positive(),
	memory_default_mib: z.number().int().positive(),
});

export type EggResourceDefaults = z.infer<typeof eggResourceDefaultsSchema>;

export const fixedLimitsSchema = z.object({
	disk_mib: z.number().int().positive(),
	swap_mib: z.number().int().min(-1),
	memory_overhead_mib: z.number().int().min(0),
	io_weight: z.number().int().min(0).max(1000).nullable(),
	allocations: z.number().int().min(0),
	databases: z.number().int().min(0),
	backups: z.number().int().min(0),
	schedules: z.number().int().min(0),
});

export const settingsSchema = z.object({
	enabled: z.boolean(),
	allowed_egg_uuids: z.array(z.uuid()),
	allowed_location_uuids: z.array(z.uuid()),
	per_server: perServerLimitsSchema,
	egg_resource_defaults: z
		.record(z.uuid(), eggResourceDefaultsSchema)
		.default({}),
	fixed: fixedLimitsSchema,
	global_quota: quotaSchema,
	role_quotas: z.record(z.string(), quotaSchema),
	user_quotas: z.record(z.string(), quotaSchema),
});

export type Settings = z.infer<typeof settingsSchema>;
export type Quota = z.infer<typeof quotaSchema>;

export const optionItemSchema = z.object({ uuid: z.uuid(), label: z.string() });
export const optionsResponseSchema = z.object({
	items: z.array(optionItemSchema),
	total: z.number(),
	page: z.number(),
	per_page: z.number(),
});

export type OptionItem = z.infer<typeof optionItemSchema>;

export const catalogVariableSchema = z.object({
	env_variable: z.string(),
	name: z.string(),
	description: z.string().nullable(),
	default_value: z.string().nullable(),
	secret: z.boolean(),
	rules: z.array(z.string()).default([]),
});

export const catalogSchema = z.object({
	enabled: z.boolean(),
	quota: quotaSchema,
	usage: z.object({
		servers: z.number(),
		cpu: z.number(),
		memory_mib: z.number(),
		has_unlimited_cpu: z.boolean(),
		has_unlimited_memory: z.boolean(),
	}),
	remaining: z.object({
		servers: z.number(),
		cpu: z.number(),
		memory_mib: z.number(),
	}),
	per_server: perServerLimitsSchema,
	fixed: fixedLimitsSchema,
	eggs: z.array(
		z.object({
			uuid: z.uuid(),
			name: z.string(),
			resource_defaults: eggResourceDefaultsSchema,
			variables: z.array(catalogVariableSchema),
		}),
	),
	locations: z.array(
		z.object({
			uuid: z.uuid(),
			name: z.string(),
			description: z.string().nullable(),
		}),
	),
});

export type Catalog = z.infer<typeof catalogSchema>;

export const eggCardBackgroundsSchema = z.record(
	z.uuid(),
	z.object({
		image_url: z.string().min(1),
		overlay_opacity: z.number().finite().min(0).max(0.9),
	}),
);

export const dashboardBackgroundSettingsSchema = z
	.object({
		egg_card_backgrounds: eggCardBackgroundsSchema.optional().default({}),
	})
	.passthrough();

export type EggCardBackgrounds = z.infer<typeof eggCardBackgroundsSchema>;

export const createdServerSchema = z.object({
	server: z.object({
		uuid: z.uuid(),
		uuid_short: z.string(),
		name: z.string(),
	}),
});
