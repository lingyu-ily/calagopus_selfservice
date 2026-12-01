import {
	Alert,
	Button,
	Group,
	NumberInput,
	Paper,
	PasswordInput,
	Select,
	SimpleGrid,
	Slider,
	Stack,
	Switch,
	Text,
	Textarea,
	TextInput,
	Title,
} from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { httpErrorToHuman } from "@/api/axios.ts";
import AccountContentContainer from "@/elements/containers/AccountContentContainer.tsx";
import Spinner from "@/elements/Spinner.tsx";
import { useToast } from "@/providers/ToastProvider.tsx";
import { createServer, getCatalog, getEggCardBackgrounds } from "./api.ts";
import type { Catalog, EggCardBackgrounds } from "./schemas.ts";
import translations from "./translations.ts";
import { useImageReady } from "./useImageReady.ts";
import {
	initialResources,
	resourcesValid as validateResources,
	resourceSliderMin,
} from "./resourceDefaults.ts";

const number = (value: string | number): number =>
	typeof value === "number" ? value : Number(value) || 0;

const CPU_SLIDER_FLOOR = 100;
const MEMORY_SLIDER_FLOOR_MIB = 512;

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function snapSliderValue(
	value: number,
	min: number,
	max: number,
	step: number,
): number {
	if (value <= min) return min;
	if (value >= max) return max;

	const regularValue = clamp(
		min + Math.round((value - min) / step) * step,
		min,
		max,
	);
	return Math.abs(max - value) < Math.abs(regularValue - value)
		? max
		: regularValue;
}

function formatCpuCores(cpuPercent: number): string {
	return Number((cpuPercent / 100).toFixed(2)).toString();
}

export default function CreateServerPage() {
	const { t } = translations.useTranslations();
	const { addToast } = useToast();
	const navigate = useNavigate();
	const [catalog, setCatalog] = useState<Catalog | null>(null);
	const [eggBackgrounds, setEggBackgrounds] = useState<EggCardBackgrounds>({});
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [eggUuid, setEggUuid] = useState<string | null>(null);
	const [locationUuid, setLocationUuid] = useState<string | null>(null);
	const [cpu, setCpu] = useState(100);
	const [memory, setMemory] = useState(1024);
	const [variables, setVariables] = useState<Record<string, string>>({});

	useEffect(() => {
		getCatalog()
			.then((value) => {
				setCatalog(value);
				setEggUuid(value.eggs[0]?.uuid ?? null);
				setLocationUuid(value.locations[0]?.uuid ?? null);
				const resources = initialResources(value, value.eggs[0]?.uuid ?? null);
				setCpu(resources.cpu);
				setMemory(resources.memory);
				const defaults = Object.fromEntries(
					(value.eggs[0]?.variables ?? []).map((variable) => [
						variable.env_variable,
						variable.default_value ?? "",
					]),
				);
				setVariables(defaults);
			})
			.catch((reason) => setError(httpErrorToHuman(reason)))
			.finally(() => setLoading(false));

		getEggCardBackgrounds()
			.then(setEggBackgrounds)
			.catch(() => setEggBackgrounds({}));
	}, []);

	const selectedEgg = useMemo(
		() => catalog?.eggs.find((egg) => egg.uuid === eggUuid),
		[catalog, eggUuid],
	);
	const selectedEggBackground = eggUuid ? eggBackgrounds[eggUuid] : undefined;
	const backgroundImageUrl = selectedEggBackground?.image_url ?? null;
	const backgroundImageReady = useImageReady(backgroundImageUrl);
	const serverCardBackgroundStyle =
		backgroundImageReady && selectedEggBackground && backgroundImageUrl
			? {
					backgroundImage: `linear-gradient(rgba(0, 0, 0, ${selectedEggBackground.overlay_opacity}), rgba(0, 0, 0, ${selectedEggBackground.overlay_opacity})), url(${JSON.stringify(backgroundImageUrl)})`,
					backgroundPosition: "center",
					backgroundRepeat: "no-repeat",
					backgroundSize: "cover",
				}
			: undefined;
	const exhausted =
		!catalog ||
		catalog.remaining.servers < 1 ||
		catalog.remaining.cpu < catalog.per_server.cpu_min ||
		catalog.remaining.memory_mib < catalog.per_server.memory_min_mib;

	const cpuMin = catalog?.per_server.cpu_min ?? 1;
	const cpuEffectiveMax = catalog
		? Math.min(catalog.per_server.cpu_max, catalog.remaining.cpu)
		: cpuMin;
	const cpuControlMax = Math.max(cpuMin, cpuEffectiveMax);
	const cpuSliderMin = resourceSliderMin(cpuMin, CPU_SLIDER_FLOOR, cpu);
	const cpuSliderUsable = cpuEffectiveMax >= cpuSliderMin;
	const memoryMin = catalog?.per_server.memory_min_mib ?? 1;
	const memoryEffectiveMax = catalog
		? Math.min(catalog.per_server.memory_max_mib, catalog.remaining.memory_mib)
		: memoryMin;
	const memoryControlMax = Math.max(memoryMin, memoryEffectiveMax);
	const memorySliderMin = resourceSliderMin(
		memoryMin,
		MEMORY_SLIDER_FLOOR_MIB,
		memory,
	);
	const memorySliderUsable = memoryEffectiveMax >= memorySliderMin;
	const cpuSliderMax = cpuSliderUsable ? cpuEffectiveMax : cpuSliderMin + 1;
	const memorySliderMax = memorySliderUsable
		? memoryEffectiveMax
		: memorySliderMin + 1;
	const resourcesValid = Boolean(
		catalog && validateResources(catalog, cpu, memory),
	);

	const selectEgg = (uuid: string | null) => {
		if (uuid === eggUuid) return;
		setEggUuid(uuid);
		if (catalog) {
			const resources = initialResources(catalog, uuid);
			setCpu(resources.cpu);
			setMemory(resources.memory);
		}
		const egg = catalog?.eggs.find((item) => item.uuid === uuid);
		setVariables(
			Object.fromEntries(
				(egg?.variables ?? []).map((variable) => [
					variable.env_variable,
					variable.default_value ?? "",
				]),
			),
		);
	};

	const doCreate = async () => {
		if (!catalog || !eggUuid || !locationUuid || !resourcesValid) return;
		setCreating(true);
		setError(null);
		try {
			const server = await createServer({
				name,
				description: description.trim() || null,
				egg_uuid: eggUuid,
				location_uuid: locationUuid,
				cpu,
				memory_mib: memory,
				variables: Object.entries(variables).map(([env_variable, value]) => ({
					env_variable,
					value,
				})),
			});
			addToast(t("create.created", {}), "success");
			navigate(`/server/${server.uuid}`);
		} catch (reason) {
			const message = httpErrorToHuman(reason);
			setError(message);
			addToast(message, "error");
		} finally {
			setCreating(false);
		}
	};

	if (loading) return <Spinner.Centered />;

	return (
		<AccountContentContainer title={t("create.title", {})}>
			<Stack gap="lg" mt="md">
				<Text c="dimmed">{t("create.description", {})}</Text>
				{error && <Alert color="red">{error}</Alert>}
				{catalog && !catalog.enabled && (
					<Alert color="yellow">{t("create.disabled", {})}</Alert>
				)}
				{catalog?.enabled && exhausted && (
					<Alert color="yellow">{t("create.exhausted", {})}</Alert>
				)}

				{catalog && (
					<Paper withBorder p="md">
						<Title order={4} mb="md">
							{t("create.quota", {})}
						</Title>
						<SimpleGrid cols={{ base: 1, md: 3 }}>
							<div>
								<Text fw={600}>{t("common.maxServers", {})}</Text>
								<Text>
									{t("create.used", {
										used: catalog.usage.servers,
										total: catalog.quota.max_servers,
									})}
								</Text>
								<Text c="dimmed">
									{t("create.remaining", {
										remaining: catalog.remaining.servers,
									})}
								</Text>
							</div>
							<div>
								<Text fw={600}>{t("common.totalCpu", {})}</Text>
								<Text>
									{t("create.used", {
										used: catalog.usage.cpu,
										total: catalog.quota.total_cpu,
									})}
								</Text>
								<Text c="dimmed">
									{t("create.remaining", { remaining: catalog.remaining.cpu })}
								</Text>
							</div>
							<div>
								<Text fw={600}>{t("common.totalMemory", {})}</Text>
								<Text>
									{t("create.used", {
										used: catalog.usage.memory_mib,
										total: catalog.quota.total_memory_mib,
									})}
								</Text>
								<Text c="dimmed">
									{t("create.remaining", {
										remaining: catalog.remaining.memory_mib,
									})}
								</Text>
							</div>
						</SimpleGrid>
					</Paper>
				)}

				{catalog?.enabled && (
					<>
						<Paper withBorder p="md" style={serverCardBackgroundStyle}>
							<Title order={4} mb="md">
								{t("create.server", {})}
							</Title>
							<Stack>
								<TextInput
									required
									minLength={3}
									maxLength={255}
									label={t("create.name", {})}
									value={name}
									onChange={(event) => setName(event.currentTarget.value)}
								/>
								<Textarea
									maxLength={1024}
									label={t("create.serverDescription", {})}
									value={description}
									onChange={(event) =>
										setDescription(event.currentTarget.value)
									}
								/>
								<SimpleGrid cols={{ base: 1, md: 2 }}>
									<Select
										required
										searchable
										label={t("create.egg", {})}
										value={eggUuid}
										onChange={selectEgg}
										data={catalog.eggs.map((egg) => ({
											value: egg.uuid,
											label: egg.name,
										}))}
									/>
									<Select
										required
										searchable
										label={t("create.location", {})}
										value={locationUuid}
										onChange={setLocationUuid}
										data={catalog.locations.map((location) => ({
											value: location.uuid,
											label: location.name,
										}))}
									/>
								</SimpleGrid>
							</Stack>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4} mb="md">
								{t("create.resources", {})}
							</Title>
							<SimpleGrid cols={{ base: 1, md: 2 }}>
								<NumberInput
									required
									label={t("common.cpu", {})}
									min={cpuMin}
									max={cpuControlMax}
									value={cpu}
									onChange={(value) => setCpu(number(value))}
								/>
								<NumberInput
									required
									label={t("common.memory", {})}
									min={memoryMin}
									max={memoryControlMax}
									value={memory}
									onChange={(value) => setMemory(number(value))}
								/>
							</SimpleGrid>
							<SimpleGrid cols={{ base: 1, md: 2 }} mt="md">
								<Slider
									min={cpuSliderMin}
									max={cpuSliderMax}
									step={1}
									value={clamp(cpu, cpuSliderMin, cpuSliderMax)}
									label={(value) =>
										t("create.cpuSliderValue", {
											percent: value,
											cores: formatCpuCores(value),
										})
									}
									aria-label={t("common.cpu", {})}
									onChange={(value) =>
										setCpu(
											snapSliderValue(value, cpuSliderMin, cpuEffectiveMax, 50),
										)
									}
									disabled={exhausted || !cpuSliderUsable}
								/>
								<Slider
									min={memorySliderMin}
									max={memorySliderMax}
									step={1}
									value={clamp(memory, memorySliderMin, memorySliderMax)}
									label={(value) => `${value} MiB`}
									aria-label={t("common.memory", {})}
									onChange={(value) =>
										setMemory(
											snapSliderValue(
												value,
												memorySliderMin,
												memoryEffectiveMax,
												512,
											),
										)
									}
									disabled={exhausted || !memorySliderUsable}
								/>
							</SimpleGrid>
						</Paper>

						<Paper withBorder p="md">
							<Title order={4} mb="md">
								{t("create.variables", {})}
							</Title>
							{selectedEgg?.variables.length ? (
								<SimpleGrid cols={{ base: 1, md: 2 }}>
									{selectedEgg.variables.map((variable) => {
										const { rules } = variable;
										const value = variables[variable.env_variable] ?? "";
										const setValue = (value: string) =>
											setVariables((current) => ({
												...current,
												[variable.env_variable]: value,
											}));
										const props = {
											id: variable.env_variable,
											label: variable.name,
											description: variable.description,
											withAsterisk: rules.includes("required"),
										};
										// Keep the same precedence and value encoding as the panel.
										const stringBoolean =
											rules.includes("in:true,false") ||
											rules.includes("in:false,true");
										if (
											rules.includes("boolean") ||
											(rules.includes("string") &&
												(stringBoolean ||
													rules.includes("in:1,0") ||
													rules.includes("in:0,1")))
										) {
											return (
												<Switch
													key={`${selectedEgg.uuid}:${variable.env_variable}`}
													{...props}
													checked={value === "1" || value === "true"}
													onChange={(event) =>
														setValue(
															stringBoolean
																? event.currentTarget.checked
																	? "true"
																	: "false"
																: event.currentTarget.checked
																	? "1"
																	: "0",
														)
													}
												/>
											);
										}
										const optionsRule = rules.find((rule) =>
											rule.startsWith("in:"),
										);
										if (optionsRule) {
											return (
												<Select
													key={`${selectedEgg.uuid}:${variable.env_variable}`}
													{...props}
													data={optionsRule
														.slice(3)
														.split(",")
														.map((option) => ({
															value: option,
															label: option,
														}))}
													value={value}
													onChange={(value) => setValue(value ?? "")}
												/>
											);
										}
										if (
											rules.some((rule) =>
												["integer", "int", "numeric", "num"].includes(rule),
											)
										) {
											return (
												<NumberInput
													key={`${selectedEgg.uuid}:${variable.env_variable}`}
													{...props}
													placeholder={variable.default_value ?? ""}
													value={value}
													onChange={(value) => setValue(String(value))}
												/>
											);
										}
										const Input = variable.secret ? PasswordInput : TextInput;
										return (
											<Input
												key={`${selectedEgg.uuid}:${variable.env_variable}`}
												{...props}
												placeholder={variable.default_value ?? ""}
												value={value}
												onChange={(event) =>
													setValue(event.currentTarget.value)
												}
											/>
										);
									})}
								</SimpleGrid>
							) : (
								<Text c="dimmed">{t("create.noVariables", {})}</Text>
							)}
						</Paper>

						<Group>
							<Button
								loading={creating}
								disabled={
									exhausted ||
									!resourcesValid ||
									name.trim().length < 3 ||
									!eggUuid ||
									!locationUuid
								}
								onClick={doCreate}
							>
								{t("create.create", {})}
							</Button>
						</Group>
					</>
				)}
			</Stack>
		</AccountContentContainer>
	);
}
