import {
	Alert,
	Button,
	Divider,
	Group,
	MultiSelect,
	NumberInput,
	Paper,
	Select,
	SimpleGrid,
	Stack,
	Switch,
	Tabs,
	Text,
	Title,
} from "@mantine/core";
import { useEffect, useState } from "react";
import { httpErrorToHuman } from "@/api/axios.ts";
import Spinner from "@/elements/Spinner.tsx";
import { useToast } from "@/providers/ToastProvider.tsx";
import { getOptions, getSettings, saveSettings } from "./api.ts";
import type {
	EggResourceDefaults,
	OptionItem,
	Quota,
	Settings,
} from "./schemas.ts";
import translations from "./translations.ts";

const number = (value: string | number): number =>
	typeof value === "number" ? value : Number(value) || 0;

function QuotaEditor({
	quota,
	onChange,
}: {
	quota: Quota;
	onChange: (quota: Quota) => void;
}) {
	const { t } = translations.useTranslations();

	return (
		<Stack gap="sm">
			<Switch
				label={t("common.enabled", {})}
				checked={quota.enabled}
				onChange={(event) =>
					onChange({ ...quota, enabled: event.currentTarget.checked })
				}
			/>
			<SimpleGrid cols={{ base: 1, md: 3 }}>
				<NumberInput
					label={t("common.maxServers", {})}
					min={0}
					value={quota.max_servers}
					onChange={(value) =>
						onChange({ ...quota, max_servers: number(value) })
					}
				/>
				<NumberInput
					label={t("common.totalCpu", {})}
					min={1}
					value={quota.total_cpu}
					onChange={(value) => onChange({ ...quota, total_cpu: number(value) })}
				/>
				<NumberInput
					label={t("common.totalMemory", {})}
					min={1}
					value={quota.total_memory_mib}
					onChange={(value) =>
						onChange({ ...quota, total_memory_mib: number(value) })
					}
				/>
			</SimpleGrid>
		</Stack>
	);
}

function OverrideEditor({
	title,
	quota,
	onChange,
	onRemove,
}: {
	title: string;
	quota: Quota;
	onChange: (quota: Quota) => void;
	onRemove: () => void;
}) {
	const { t } = translations.useTranslations();
	return (
		<Paper withBorder p="md">
			<Group justify="space-between" mb="sm">
				<Text fw={600}>{title}</Text>
				<Button color="red" variant="subtle" size="xs" onClick={onRemove}>
					{t("common.remove", {})}
				</Button>
			</Group>
			<QuotaEditor quota={quota} onChange={onChange} />
		</Paper>
	);
}

export default function ConfigurationPage() {
	const { t } = translations.useTranslations();
	const { addToast } = useToast();
	const [settings, setSettings] = useState<Settings | null>(null);
	const [options, setOptions] = useState<
		Record<"eggs" | "locations" | "roles" | "users", OptionItem[]>
	>({
		eggs: [],
		locations: [],
		roles: [],
		users: [],
	});
	const [newRole, setNewRole] = useState<string | null>(null);
	const [newUser, setNewUser] = useState<string | null>(null);
	const [newEgg, setNewEgg] = useState<string | null>(null);
	const [activeTab, setActiveTab] = useState<string>("general");
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		Promise.all([
			getSettings(),
			getOptions("eggs"),
			getOptions("locations"),
			getOptions("roles"),
			getOptions("users"),
		])
			.then(([value, eggs, locations, roles, users]) => {
				setSettings(value);
				setOptions({ eggs, locations, roles, users });
			})
			.catch((reason) => setError(httpErrorToHuman(reason)))
			.finally(() => setLoading(false));
	}, []);

	if (loading) return <Spinner.Centered />;
	if (!settings) return <Alert color="red">{error}</Alert>;

	const setQuota = (
		key: "role_quotas" | "user_quotas",
		uuid: string,
		quota: Quota | null,
	) => {
		setSettings((current) => {
			if (!current) return current;
			const values = { ...current[key] };
			if (quota) values[uuid] = quota;
			else delete values[uuid];
			return { ...current, [key]: values };
		});
	};

	const labels = new Map(
		[...options.roles, ...options.users].map((item) => [item.uuid, item.label]),
	);
	const eggLabels = new Map(
		options.eggs.map((item) => [item.uuid, item.label]),
	);
	const setEggDefaults = (
		uuid: string,
		defaults: EggResourceDefaults | null,
	) => {
		setSettings((current) => {
			if (!current) return current;
			const values = { ...current.egg_resource_defaults };
			if (defaults) values[uuid] = defaults;
			else delete values[uuid];
			return { ...current, egg_resource_defaults: values };
		});
	};
	const doSave = async () => {
		setSaving(true);
		setError(null);
		try {
			const saved = await saveSettings(settings);
			setSettings(saved);
			addToast(t("configuration.saved", {}), "success");
		} catch (reason) {
			const message = httpErrorToHuman(reason);
			setError(message);
			addToast(message, "error");
		} finally {
			setSaving(false);
		}
	};

	return (
		<Stack gap="lg">
			<div>
				<Title order={3}>{t("configuration.title", {})}</Title>
				<Text c="dimmed">{t("configuration.description", {})}</Text>
			</div>
			{error && <Alert color="red">{error}</Alert>}

			<Tabs
				value={activeTab}
				onChange={(value) => setActiveTab(value ?? "general")}
				keepMounted={false}
				styles={{ tab: { whiteSpace: "normal", minWidth: 0 } }}
			>
				<Tabs.List grow>
					<Tabs.Tab value="general">
						{t("configuration.generalTab", {})}
					</Tabs.Tab>
					<Tabs.Tab value="egg-defaults">
						{t("configuration.eggDefaults", {})}
					</Tabs.Tab>
				</Tabs.List>
				<Tabs.Panel value="general" pt="md">
					<Stack gap="lg">
						<Paper withBorder p="md">
							<Switch
								label={t("configuration.status", {})}
								checked={settings.enabled}
								onChange={(event) =>
									setSettings({
										...settings,
										enabled: event.currentTarget.checked,
									})
								}
							/>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4} mb="md">
								{t("configuration.allowlists", {})}
							</Title>
							<SimpleGrid cols={{ base: 1, md: 2 }}>
								<MultiSelect
									searchable
									label={t("configuration.eggs", {})}
									data={options.eggs.map((item) => ({
										value: item.uuid,
										label: item.label,
									}))}
									value={settings.allowed_egg_uuids}
									onChange={(value) => {
										setSettings({
											...settings,
											allowed_egg_uuids: value,
											egg_resource_defaults: Object.fromEntries(
												Object.entries(settings.egg_resource_defaults).filter(
													([uuid]) => value.includes(uuid),
												),
											),
										});
										if (newEgg && !value.includes(newEgg)) setNewEgg(null);
									}}
								/>
								<MultiSelect
									searchable
									label={t("configuration.locations", {})}
									data={options.locations.map((item) => ({
										value: item.uuid,
										label: item.label,
									}))}
									value={settings.allowed_location_uuids}
									onChange={(value) =>
										setSettings({ ...settings, allowed_location_uuids: value })
									}
								/>
							</SimpleGrid>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4} mb="md">
								{t("configuration.perServer", {})}
							</Title>
							<SimpleGrid cols={{ base: 1, md: 3 }}>
								{(["cpu", "memory"] as const).flatMap((resource) =>
									(["min", "default", "max"] as const).map((kind) => {
										const key =
											resource === "cpu"
												? (`cpu_${kind}` as const)
												: (`memory_${kind}_mib` as const);
										const labelKey =
											kind === "min"
												? "minimum"
												: kind === "default"
													? "defaultValue"
													: "maximum";
										return (
											<NumberInput
												key={key}
												min={1}
												label={`${resource === "cpu" ? t("common.cpu", {}) : t("common.memory", {})} — ${t(`configuration.${labelKey}`, {})}`}
												value={settings.per_server[key]}
												onChange={(value) =>
													setSettings({
														...settings,
														per_server: {
															...settings.per_server,
															[key]: number(value),
														},
													})
												}
											/>
										);
									}),
								)}
							</SimpleGrid>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4} mb="md">
								{t("configuration.fixed", {})}
							</Title>
							<SimpleGrid cols={{ base: 1, md: 4 }}>
								{(
									[
										["disk_mib", "disk"],
										["swap_mib", "swap"],
										["memory_overhead_mib", "memoryOverhead"],
										["io_weight", "ioWeight"],
										["allocations", "allocations"],
										["databases", "databases"],
										["backups", "backups"],
										["schedules", "schedules"],
									] as const
								).map(([key, label]) => (
									<NumberInput
										key={key}
										min={key === "swap_mib" ? -1 : 0}
										max={key === "io_weight" ? 1000 : undefined}
										label={t(`configuration.${label}`, {})}
										value={settings.fixed[key] ?? ""}
										onChange={(value) =>
											setSettings({
												...settings,
												fixed: {
													...settings.fixed,
													[key]:
														key === "io_weight" && value === ""
															? null
															: number(value),
												},
											})
										}
									/>
								))}
							</SimpleGrid>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4} mb="md">
								{t("configuration.globalQuota", {})}
							</Title>
							<QuotaEditor
								quota={settings.global_quota}
								onChange={(global_quota) =>
									setSettings({ ...settings, global_quota })
								}
							/>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4}>{t("configuration.roleOverrides", {})}</Title>
							<Group align="end" my="md">
								<Select
									searchable
									flex={1}
									value={newRole}
									onChange={setNewRole}
									data={options.roles
										.filter((item) => !settings.role_quotas[item.uuid])
										.map((item) => ({ value: item.uuid, label: item.label }))}
								/>
								<Button
									disabled={!newRole}
									onClick={() => {
										if (newRole)
											setQuota("role_quotas", newRole, {
												...settings.global_quota,
											});
										setNewRole(null);
									}}
								>
									{t("configuration.addRole", {})}
								</Button>
							</Group>
							<Stack>
								{Object.entries(settings.role_quotas).map(([uuid, quota]) => (
									<OverrideEditor
										key={uuid}
										title={labels.get(uuid) ?? uuid}
										quota={quota}
										onChange={(value) => setQuota("role_quotas", uuid, value)}
										onRemove={() => setQuota("role_quotas", uuid, null)}
									/>
								))}
							</Stack>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4}>{t("configuration.userOverrides", {})}</Title>
							<Group align="end" my="md">
								<Select
									searchable
									flex={1}
									value={newUser}
									onChange={setNewUser}
									data={options.users
										.filter((item) => !settings.user_quotas[item.uuid])
										.map((item) => ({ value: item.uuid, label: item.label }))}
								/>
								<Button
									disabled={!newUser}
									onClick={() => {
										if (newUser)
											setQuota("user_quotas", newUser, {
												...settings.global_quota,
											});
										setNewUser(null);
									}}
								>
									{t("configuration.addUser", {})}
								</Button>
							</Group>
							<Stack>
								{Object.entries(settings.user_quotas).map(([uuid, quota]) => (
									<OverrideEditor
										key={uuid}
										title={labels.get(uuid) ?? uuid}
										quota={quota}
										onChange={(value) => setQuota("user_quotas", uuid, value)}
										onRemove={() => setQuota("user_quotas", uuid, null)}
									/>
								))}
							</Stack>
						</Paper>
					</Stack>
				</Tabs.Panel>
				<Tabs.Panel value="egg-defaults" pt="md">
					<Paper withBorder p="md">
						<Title order={4} mb="md">
							{t("configuration.eggDefaults", {})}
						</Title>
						<Text c="dimmed" size="sm">
							{t("configuration.eggDefaultsDescription", {})}
						</Text>
						<Group align="end" my="md">
							<Select
								searchable
								flex={1}
								label={t("create.egg", {})}
								value={newEgg}
								onChange={setNewEgg}
								data={settings.allowed_egg_uuids
									.filter((uuid) => !settings.egg_resource_defaults[uuid])
									.map((uuid) => ({
										value: uuid,
										label: eggLabels.get(uuid) ?? uuid,
									}))}
							/>
							<Button
								disabled={!newEgg}
								onClick={() => {
									if (newEgg)
										setEggDefaults(newEgg, {
											cpu_default: settings.per_server.cpu_default,
											memory_default_mib:
												settings.per_server.memory_default_mib,
										});
									setNewEgg(null);
								}}
							>
								{t("configuration.addEggDefaults", {})}
							</Button>
						</Group>
						<Stack>
							{Object.entries(settings.egg_resource_defaults).map(
								([uuid, defaults]) => (
									<Paper key={uuid} withBorder p="md">
										<Group justify="space-between" mb="sm">
											<Text fw={600}>{eggLabels.get(uuid) ?? uuid}</Text>
											<Button
												color="red"
												variant="subtle"
												size="xs"
												onClick={() => setEggDefaults(uuid, null)}
											>
												{t("common.remove", {})}
											</Button>
										</Group>
										<SimpleGrid cols={{ base: 1, md: 2 }}>
											<NumberInput
												allowDecimal={false}
												min={settings.per_server.cpu_min}
												max={settings.per_server.cpu_max}
												label={`${t("common.cpu", {})} — ${t("configuration.defaultValue", {})}`}
												value={defaults.cpu_default}
												onChange={(value) =>
													setEggDefaults(uuid, {
														...defaults,
														cpu_default: number(value),
													})
												}
											/>
											<NumberInput
												allowDecimal={false}
												min={settings.per_server.memory_min_mib}
												max={settings.per_server.memory_max_mib}
												label={`${t("common.memory", {})} — ${t("configuration.defaultValue", {})}`}
												value={defaults.memory_default_mib}
												onChange={(value) =>
													setEggDefaults(uuid, {
														...defaults,
														memory_default_mib: number(value),
													})
												}
											/>
										</SimpleGrid>
									</Paper>
								),
							)}
						</Stack>
					</Paper>
				</Tabs.Panel>
			</Tabs>

			<Divider />
			<Group>
				<Button loading={saving} onClick={doSave}>
					{t("common.save", {})}
				</Button>
			</Group>
		</Stack>
	);
}
