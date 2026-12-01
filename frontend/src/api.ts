import { z } from "zod";
import { axiosInstance } from "@/api/axios.ts";
import {
	type Catalog,
	catalogSchema,
	createdServerSchema,
	dashboardBackgroundSettingsSchema,
	type EggCardBackgrounds,
	type OptionItem,
	optionsResponseSchema,
	type Settings,
	settingsSchema,
} from "./schemas.ts";

const base = "/api/client/extensions/ily.gfs.selfservice";
const adminBase = "/api/admin/extensions/ily.gfs.selfservice";
const dashboardBackgroundBase =
	"/api/client/extensions/dev.local.dashboardbackground";

export async function getSettings(): Promise<Settings> {
	const { data } = await axiosInstance.get(`${adminBase}/settings`);
	return settingsSchema.parse(data.settings);
}

export async function saveSettings(settings: Settings): Promise<Settings> {
	const { data } = await axiosInstance.put(`${adminBase}/settings`, settings);
	return settingsSchema.parse(data.settings);
}

export async function getOptions(
	type: "eggs" | "locations" | "roles" | "users",
): Promise<OptionItem[]> {
	const { data } = await axiosInstance.get(`${adminBase}/options`, {
		params: { type, page: 1, per_page: 100 },
	});
	return optionsResponseSchema.parse(data).items;
}

export async function getCatalog(): Promise<Catalog> {
	const { data } = await axiosInstance.get(`${base}/catalog`);
	return catalogSchema.parse(data);
}

export async function getEggCardBackgrounds(): Promise<EggCardBackgrounds> {
	const { data } = await axiosInstance.get(
		`${dashboardBackgroundBase}/settings`,
	);
	return dashboardBackgroundSettingsSchema.parse(data.settings)
		.egg_card_backgrounds;
}

export const createServerPayloadSchema = z.object({
	name: z.string().min(3).max(255),
	description: z.string().max(1024).nullable(),
	egg_uuid: z.uuid(),
	location_uuid: z.uuid(),
	cpu: z.number().int().positive(),
	memory_mib: z.number().int().positive(),
	variables: z.array(
		z.object({ env_variable: z.string(), value: z.string().max(4096) }),
	),
});

export type CreateServerPayload = z.infer<typeof createServerPayloadSchema>;

export async function createServer(payload: CreateServerPayload) {
	const { data } = await axiosInstance.post(
		`${base}/servers`,
		createServerPayloadSchema.parse(payload),
	);
	return createdServerSchema.parse(data).server;
}

export const deleteServerPayloadSchema = z.object({
	confirm_name: z.string().min(1).max(255),
});

export async function deleteOwnedServer(
	serverUuid: string,
	confirmName: string,
): Promise<void> {
	await axiosInstance.delete(`${base}/servers/${serverUuid}`, {
		data: deleteServerPayloadSchema.parse({ confirm_name: confirmName }),
	});
}
