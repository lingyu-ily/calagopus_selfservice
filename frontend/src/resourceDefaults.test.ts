import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import {
	initialResources,
	resourcesValid,
	resourceSliderMin,
} from "./resourceDefaults.ts";
import {
	catalogSchema,
	catalogVariableSchema,
	eggResourceDefaultsSchema,
	settingsSchema,
	type Catalog,
} from "./schemas.ts";
import * as resourceDefaults from "./resourceDefaults.ts";

const require = createRequire(import.meta.url);
const { transformSync } = require(
	process.env.SELFSERVICE_ESBUILD_PATH ?? "esbuild",
);

type Element = { type: string; props: Record<string, any> };

// Exercise the real page event handlers and JSX with a minimal hook renderer.
// External APIs are mocked; no server is created by these tests.
function renderPage(file: string, api: Record<string, any>) {
	const states: any[] = [];
	const effects: (() => void)[] = [];
	let stateIndex = 0;
	let mounted = false;
	const Tabs = Object.assign(() => {}, {
		List: "Tabs.List",
		Panel: "Tabs.Panel",
		Tab: "Tabs.Tab",
	});
	const jsx = (type: string | typeof Tabs, props: Record<string, any>) => ({
		type: type === Tabs ? "Tabs" : type,
		props,
	});
	const module = { exports: {} as { default: () => Element } };
	const code = transformSync(
		readFileSync(new URL(file, import.meta.url), "utf8"),
		{ loader: "tsx", format: "cjs", jsx: "automatic" },
	).code;
	runInNewContext(code, {
		module,
		exports: module.exports,
		Object,
		Number,
		Math,
		JSON,
		require: (name: string) => {
			if (name === "react/jsx-runtime")
				return { jsx, jsxs: jsx, Fragment: "Fragment" };
			if (name === "react")
				return {
					useState: (initial: any) => {
						const index = stateIndex++;
						if (!(index in states)) states[index] = initial;
						return [
							states[index],
							(value: any) => {
								states[index] =
									typeof value === "function" ? value(states[index]) : value;
							},
						];
					},
					useEffect: (effect: () => void) => {
						if (!mounted) effects.push(effect);
					},
					useMemo: (compute: () => any) => compute(),
				};
			if (name === "@mantine/core")
				return new Proxy(
					{},
					{ get: (_, key) => (key === "Tabs" ? Tabs : key) },
				);
			if (name === "react-router") return { useNavigate: () => () => {} };
			if (name === "@/api/axios.ts") return { httpErrorToHuman: String };
			if (name === "@/providers/ToastProvider.tsx")
				return { useToast: () => ({ addToast: () => {} }) };
			if (name === "./api.ts") return api;
			if (name === "./translations.ts")
				return {
					__esModule: true,
					default: { useTranslations: () => ({ t: (key: string) => key }) },
				};
			if (name === "./resourceDefaults.ts") return resourceDefaults;
			if (name === "./useImageReady.ts") return { useImageReady: () => false };
			if (name === "@/elements/Spinner.tsx")
				return { __esModule: true, default: { Centered: "Spinner" } };
			if (name === "@/elements/containers/AccountContentContainer.tsx")
				return { __esModule: true, default: "Container" };
			throw new Error(`Unexpected import: ${name}`);
		},
	});
	let tree: Element;
	const render = () => {
		stateIndex = 0;
		tree = module.exports.default();
		mounted = true;
		return tree;
	};
	const elements = () => {
		const found: Element[] = [];
		const visit = (node: any, activeTab?: string) => {
			if (Array.isArray(node)) {
				node.forEach((child) => visit(child, activeTab));
				return;
			}
			if (!node || typeof node !== "object" || !node.props) return;
			if (node.type === "Tabs") activeTab = node.props.value;
			if (node.type === "Tabs.Panel" && node.props.value !== activeTab) return;
			found.push(node);
			visit(node.props.children, activeTab);
		};
		visit(tree);
		return found;
	};
	const find = (type: string, prop: string, value: any) => {
		const element = elements().find(
			(item) => item.type === type && item.props[prop] === value,
		);
		assert.ok(element, `${type} with ${prop}=${value}`);
		return element.props;
	};
	render();
	return {
		render,
		find,
		elements,
		switchTab: (value: string) => {
			const tabs = elements().find((item) => item.type === "Tabs");
			assert.ok(tabs);
			tabs.props.onChange(value);
			render();
		},
		load: async () => {
			effects.forEach((effect) => effect());
			await new Promise((resolve) => setImmediate(resolve));
			render();
		},
	};
}

export const eggA = "00000000-0000-4000-8000-000000000001";
export const eggB = "00000000-0000-4000-8000-000000000002";

export function makeCatalog(): Catalog {
	return catalogSchema.parse({
		enabled: true,
		quota: {
			enabled: true,
			max_servers: 3,
			total_cpu: 1000,
			total_memory_mib: 8192,
		},
		usage: {
			servers: 0,
			cpu: 0,
			memory_mib: 0,
			has_unlimited_cpu: false,
			has_unlimited_memory: false,
		},
		remaining: { servers: 3, cpu: 1000, memory_mib: 8192 },
		per_server: {
			cpu_min: 25,
			cpu_default: 200,
			cpu_max: 500,
			memory_min_mib: 256,
			memory_default_mib: 2048,
			memory_max_mib: 4096,
		},
		fixed: {
			disk_mib: 10240,
			swap_mib: 0,
			memory_overhead_mib: 0,
			io_weight: null,
			allocations: 1,
			databases: 0,
			backups: 0,
			schedules: 5,
		},
		eggs: [
			{
				uuid: eggA,
				name: "Egg A",
				resource_defaults: { cpu_default: 75, memory_default_mib: 384 },
				variables: [],
			},
			{
				uuid: eggB,
				name: "Egg B",
				resource_defaults: { cpu_default: 325, memory_default_mib: 1537 },
				variables: [],
			},
		],
		locations: [
			{
				uuid: "00000000-0000-4000-8000-000000000003",
				name: "Location",
				description: null,
			},
		],
	});
}

describe("Egg resource defaults", () => {
	it("reads legacy settings without overrides", () => {
		const catalog = makeCatalog();
		const settings = settingsSchema.parse({
			enabled: true,
			allowed_egg_uuids: [eggA],
			allowed_location_uuids: [],
			per_server: catalog.per_server,
			fixed: catalog.fixed,
			global_quota: catalog.quota,
			role_quotas: {},
			user_quotas: {},
		});
		assert.deepEqual(settings.egg_resource_defaults, {});
		const withOverride = settingsSchema.parse({
			...settings,
			egg_resource_defaults: {
				[eggA]: { cpu_default: 75, memory_default_mib: 384 },
			},
		});
		assert.equal(withOverride.egg_resource_defaults[eggA].cpu_default, 75);
	});
	it("preserves defaults below slider floors and between steps", () => {
		const catalog = makeCatalog();
		assert.deepEqual(initialResources(catalog, eggA), { cpu: 75, memory: 384 });
		assert.deepEqual(initialResources(catalog, eggB), {
			cpu: 325,
			memory: 1537,
		});
		assert.equal(resourceSliderMin(25, 100, 75), 75);
		assert.equal(resourceSliderMin(256, 512, 384), 384);
		assert.equal(resourceSliderMin(25, 100, 325), 100);
	});
	it("falls back to global defaults when there is no selected Egg", () => {
		assert.deepEqual(initialResources(makeCatalog(), null), {
			cpu: 200,
			memory: 2048,
		});
	});
	it("caps each resource independently to quota and global maximum", () => {
		const catalog = makeCatalog();
		catalog.remaining.cpu = 150;
		catalog.remaining.memory_mib = 777;
		assert.deepEqual(initialResources(catalog, eggB), {
			cpu: 150,
			memory: 777,
		});
		assert.equal(resourcesValid(catalog, 150, 777), true);
		catalog.remaining.cpu = 1000;
		assert.deepEqual(initialResources(catalog, eggB), {
			cpu: 325,
			memory: 777,
		});
		catalog.eggs[1].resource_defaults.cpu_default = 600;
		assert.equal(initialResources(catalog, eggB).cpu, 500);
	});
	it("rejects creation when either remaining resource is below the minimum", () => {
		for (const remaining of [
			{ cpu: 24, memory_mib: 4096 },
			{ cpu: 500, memory_mib: 255 },
			{ cpu: 0, memory_mib: 0 },
		]) {
			const catalog = makeCatalog();
			Object.assign(catalog.remaining, remaining);
			const resources = initialResources(catalog, eggA);
			assert.equal(
				resourcesValid(catalog, resources.cpu, resources.memory),
				false,
			);
		}
	});
	it("accepts manual values within limits and rejects invalid values", () => {
		const catalog = makeCatalog();
		assert.equal(resourcesValid(catalog, 50, 512), true);
		for (const [cpu, memory] of [
			[0, 512],
			[501, 512],
			[50.5, 512],
			[50, 255],
			[50, 4097],
			[50, 512.5],
			[NaN, 512],
		]) {
			assert.equal(resourcesValid(catalog, cpu, memory), false);
		}
	});
	it("rejects incomplete, fractional, zero and negative overrides", () => {
		for (const value of [
			{ cpu_default: 50 },
			{ memory_default_mib: 512 },
			{ cpu_default: 50.5, memory_default_mib: 512 },
			{ cpu_default: 50, memory_default_mib: 512.5 },
			{ cpu_default: 0, memory_default_mib: 512 },
			{ cpu_default: 50, memory_default_mib: -1 },
		])
			assert.equal(eggResourceDefaultsSchema.safeParse(value).success, false);
	});
});

describe("Create page resource interactions", () => {
	it("loads and switches defaults, preserves manual edits, and submits exact values", async () => {
		let submitted: any;
		const page = renderPage("./CreateServerPage.tsx", {
			getCatalog: async () => makeCatalog(),
			getEggCardBackgrounds: async () => ({}),
			createServer: async (payload: any) => {
				submitted = payload;
				return { uuid: eggA };
			},
		});
		await page.load();
		const values = () => [
			page.find("NumberInput", "label", "common.cpu").value,
			page.find("NumberInput", "label", "common.memory").value,
		];
		assert.deepEqual(values(), [75, 384]);
		assert.equal(page.find("Slider", "aria-label", "common.cpu").value, 75);
		assert.equal(page.find("Slider", "aria-label", "common.memory").value, 384);
		page.find("Select", "label", "create.egg").onChange(eggB);
		page.render();
		assert.deepEqual(values(), [325, 1537]);
		assert.equal(
			page.find("Slider", "aria-label", "common.memory").value,
			1537,
		);
		page.find("NumberInput", "label", "common.cpu").onChange(250);
		page.find("NumberInput", "label", "common.memory").onChange(1001);
		page.render();
		page
			.find("TextInput", "label", "create.name")
			.onChange({ currentTarget: { value: "Test server" } });
		page.render();
		assert.deepEqual(values(), [250, 1001]);
		page.find("Select", "label", "create.egg").onChange(eggB);
		page.render();
		assert.deepEqual(values(), [250, 1001]);
		assert.equal(
			page.find("Button", "children", "create.create").disabled,
			false,
		);
		await page.find("Button", "children", "create.create").onClick();
		assert.equal(submitted.cpu, 250);
		assert.equal(submitted.memory_mib, 1001);
		assert.equal(submitted.egg_uuid, eggB);
		page.find("Select", "label", "create.egg").onChange(eggA);
		page.render();
		assert.deepEqual(values(), [75, 384]);
	});
	it("caps defaults to remaining quota and blocks exhausted resources", async () => {
		for (const [cpu, memory, disabled] of [
			[60, 300, false],
			[24, 300, true],
			[60, 255, true],
		] as [number, number, boolean][]) {
			const catalog = makeCatalog();
			catalog.remaining.cpu = cpu;
			catalog.remaining.memory_mib = memory;
			const page = renderPage("./CreateServerPage.tsx", {
				getCatalog: async () => catalog,
				getEggCardBackgrounds: async () => ({}),
			});
			await page.load();
			page
				.find("TextInput", "label", "create.name")
				.onChange({ currentTarget: { value: "Test server" } });
			page.render();
			assert.equal(
				page.find("Button", "children", "create.create").disabled,
				disabled,
			);
			if (!disabled) {
				assert.equal(page.find("NumberInput", "label", "common.cpu").value, 60);
				assert.equal(
					page.find("NumberInput", "label", "common.memory").value,
					300,
				);
			}
		}
	});
});

describe("Create page startup variable interactions", () => {
	const variable = (
		rules: string[],
		defaultValue = "",
		secret = false,
		env = "SETTING",
	) =>
		catalogVariableSchema.parse({
			env_variable: env,
			name: env,
			description: "Egg setting description",
			default_value: defaultValue,
			secret,
			rules,
		});
	const loadVariables = async (
		variables: Catalog["eggs"][number]["variables"],
	) => {
		const catalog = makeCatalog();
		catalog.eggs[0].variables = variables;
		let submitted: any;
		const page = renderPage("./CreateServerPage.tsx", {
			getCatalog: async () => catalog,
			getEggCardBackgrounds: async () => ({}),
			createServer: async (payload: any) => {
				submitted = payload;
				return { uuid: eggA };
			},
		});
		await page.load();
		return {
			...page,
			submit: async () => {
				page
					.find("TextInput", "label", "create.name")
					.onChange({ currentTarget: { value: "Variable test server" } });
				page.render();
				await page.find("Button", "children", "create.create").onClick();
				return JSON.parse(JSON.stringify(submitted));
			},
		};
	};

	it("accepts legacy catalog variables and preserves supplied rules", () => {
		const legacy = {
			env_variable: "LEGACY",
			name: "Legacy",
			description: null,
			default_value: "text",
			secret: false,
		};
		assert.deepEqual(catalogVariableSchema.parse(legacy).rules, []);
		const rules = ["required", "string", "in:false,true"];
		assert.deepEqual(
			catalogVariableSchema.parse({ ...legacy, rules }).rules,
			rules,
		);
		assert.equal(
			catalogVariableSchema.safeParse({ ...legacy, rules: "boolean" }).success,
			false,
		);
	});

	it("uses controlled switches and the panel's encodings in either rule order", async () => {
		for (const [rules, initial, checked, on, off] of [
			[["boolean"], "1", true, "1", "0"],
			[["boolean"], "0", false, "1", "0"],
			[["boolean"], "true", true, "1", "0"],
			[["boolean"], "false", false, "1", "0"],
			[["required", "string", "in:1,0"], "1", true, "1", "0"],
			[["required", "string", "in:0,1"], "0", false, "1", "0"],
			[["required", "string", "in:true,false"], "true", true, "true", "false"],
			[
				["required", "string", "in:false,true"],
				"false",
				false,
				"true",
				"false",
			],
			[["boolean", "in:false,true"], "false", false, "true", "false"],
		] as [string[], string, boolean, string, string][]) {
			const page = await loadVariables([variable(rules, initial)]);
			assert.equal(page.find("Switch", "id", "SETTING").checked, checked);
			assert.equal(
				page.find("Switch", "id", "SETTING").description,
				"Egg setting description",
			);
			assert.equal(
				page.find("Switch", "id", "SETTING").withAsterisk,
				rules.includes("required"),
			);
			assert.equal(
				page.find("Switch", "id", "SETTING").defaultChecked,
				undefined,
			);
			assert.equal((await page.submit()).variables[0].value, initial);
			page
				.find("Switch", "id", "SETTING")
				.onChange({ currentTarget: { checked: true } });
			page.render();
			assert.equal(page.find("Switch", "id", "SETTING").checked, true);
			assert.equal((await page.submit()).variables[0].value, on);
			page
				.find("Switch", "id", "SETTING")
				.onChange({ currentTarget: { checked: false } });
			page.render();
			assert.equal(page.find("Switch", "id", "SETTING").checked, false);
			assert.equal((await page.submit()).variables[0].value, off);
		}
	});

	it("keeps blank boolean defaults until the user toggles", async () => {
		const page = await loadVariables([variable(["boolean"])]);
		assert.equal(page.find("Switch", "id", "SETTING").checked, false);
		assert.equal((await page.submit()).variables[0].value, "");
	});

	it("uses the first in rule for ordered options and maps clearing to an empty string", async () => {
		const page = await loadVariables([
			variable(
				[
					"required",
					"string",
					"in:survival,creative,adventure",
					"in:creative,survival",
				],
				"creative",
			),
			variable(["in:0,1"], "0", false, "BINARY_WITHOUT_STRING"),
		]);
		assert.deepEqual(
			JSON.parse(JSON.stringify(page.find("Select", "id", "SETTING").data)),
			[
				{ value: "survival", label: "survival" },
				{ value: "creative", label: "creative" },
				{ value: "adventure", label: "adventure" },
			],
		);
		assert.equal(page.find("Select", "id", "SETTING").value, "creative");
		assert.equal(page.find("Select", "id", "SETTING").withAsterisk, true);
		assert.equal(page.find("Select", "id", "BINARY_WITHOUT_STRING").value, "0");
		page.find("Select", "id", "SETTING").onChange("adventure");
		page.render();
		assert.equal((await page.submit()).variables[0].value, "adventure");
		page.find("Select", "id", "SETTING").onChange(null);
		page.render();
		assert.equal(page.find("Select", "id", "SETTING").value, "");
		assert.equal((await page.submit()).variables[0].value, "");
	});

	it("renders every numeric alias and submits numbers, precise strings and blanks as strings", async () => {
		for (const rule of ["integer", "int", "numeric", "num"]) {
			const page = await loadVariables([variable(["required", rule], "-7")]);
			assert.equal(page.find("NumberInput", "id", "SETTING").value, "-7");
			assert.equal(page.find("NumberInput", "id", "SETTING").placeholder, "-7");
			assert.equal(
				page.find("NumberInput", "id", "SETTING").withAsterisk,
				true,
			);
			for (const value of [0, -5, 12.5, "9007199254740993", ""]) {
				page.find("NumberInput", "id", "SETTING").onChange(value);
				page.render();
				assert.equal(
					page.find("NumberInput", "id", "SETTING").value,
					String(value),
				);
				assert.equal((await page.submit()).variables[0].value, String(value));
			}
		}
	});

	it("matches panel precedence even for secret variables", async () => {
		const page = await loadVariables([
			variable(["boolean", "in:0,1", "integer"], "", true, "SWITCH"),
			variable(["in:easy,hard", "numeric"], "", true, "SELECT"),
			variable(["integer"], "", true, "NUMBER"),
			variable(["required", "string"], "", true, "PASSWORD"),
			variable([], "text", false, "TEXT"),
		]);
		for (const [control, env] of [
			["Switch", "SWITCH"],
			["Select", "SELECT"],
			["NumberInput", "NUMBER"],
			["PasswordInput", "PASSWORD"],
			["TextInput", "TEXT"],
		])
			assert.equal(page.find(control, "id", env).label, env);
		assert.equal(page.find("PasswordInput", "id", "PASSWORD").value, "");
		assert.equal(
			page.find("PasswordInput", "id", "PASSWORD").withAsterisk,
			true,
		);
		assert.equal(page.find("TextInput", "id", "TEXT").value, "text");
		page
			.find("PasswordInput", "id", "PASSWORD")
			.onChange({ currentTarget: { value: "new secret" } });
		page
			.find("TextInput", "id", "TEXT")
			.onChange({ currentTarget: { value: "edited" } });
		page.render();
		const values = Object.fromEntries(
			(await page.submit()).variables.map((v: any) => [
				v.env_variable,
				v.value,
			]),
		);
		assert.equal(values.PASSWORD, "new secret");
		assert.equal(values.TEXT, "edited");
	});

	it("resets same-name controls on Egg changes and preserves edits when reselecting the same Egg", async () => {
		const catalog = makeCatalog();
		catalog.eggs[0].variables = [
			variable(["string", "in:true,false"], "true"),
			variable(["in:easy,hard"], "easy", false, "MODE"),
			variable(["integer"], "3", false, "COUNT"),
			variable([], "first", false, "ONLY_A"),
		];
		catalog.eggs[1].variables = [
			variable(["string", "in:0,1"], "0"),
			variable(["in:creative,survival"], "creative", false, "MODE"),
			variable(["numeric"], "12.5", false, "COUNT"),
		];
		let submitted: any;
		const page = renderPage("./CreateServerPage.tsx", {
			getCatalog: async () => catalog,
			getEggCardBackgrounds: async () => ({}),
			createServer: async (payload: any) => {
				submitted = payload;
				return { uuid: eggA };
			},
		});
		await page.load();
		assert.equal(page.find("Switch", "id", "SETTING").checked, true);
		page
			.find("Switch", "id", "SETTING")
			.onChange({ currentTarget: { checked: false } });
		page.render();
		page.find("Select", "label", "create.egg").onChange(eggA);
		page.render();
		assert.equal(page.find("Switch", "id", "SETTING").checked, false);
		page.find("Select", "label", "create.egg").onChange(eggB);
		page.render();
		assert.equal(page.find("Switch", "id", "SETTING").checked, false);
		assert.equal(page.find("Select", "id", "MODE").value, "creative");
		assert.equal(page.find("NumberInput", "id", "COUNT").value, "12.5");
		assert.equal(
			page.elements().some((element) => element.props.id === "ONLY_A"),
			false,
		);
		page
			.find("Switch", "id", "SETTING")
			.onChange({ currentTarget: { checked: true } });
		page.find("Select", "id", "MODE").onChange("survival");
		page.find("NumberInput", "id", "COUNT").onChange(0);
		page
			.find("TextInput", "label", "create.name")
			.onChange({ currentTarget: { value: "Test server" } });
		page.render();
		await page.find("Button", "children", "create.create").onClick();
		assert.equal(submitted.egg_uuid, eggB);
		assert.deepEqual(JSON.parse(JSON.stringify(submitted.variables)), [
			{ env_variable: "SETTING", value: "1" },
			{ env_variable: "MODE", value: "survival" },
			{ env_variable: "COUNT", value: "0" },
		]);
		page.find("Select", "label", "create.egg").onChange(eggA);
		page.render();
		assert.equal(page.find("Switch", "id", "SETTING").checked, true);
		assert.equal(page.find("Select", "id", "MODE").value, "easy");
		assert.equal(page.find("NumberInput", "id", "COUNT").value, "3");
	});
});

describe("Configuration page Egg defaults", () => {
	it("adds global defaults, edits, saves, removes and prunes disallowed Eggs", async () => {
		const catalog = makeCatalog();
		const settings = settingsSchema.parse({
			enabled: true,
			allowed_egg_uuids: [eggA, eggB],
			allowed_location_uuids: [catalog.locations[0].uuid],
			per_server: catalog.per_server,
			fixed: catalog.fixed,
			global_quota: catalog.quota,
			role_quotas: {},
			user_quotas: {},
		});
		let saved: any;
		const page = renderPage("./ConfigurationPage.tsx", {
			getSettings: async () => settings,
			getOptions: async (kind: string) =>
				kind === "eggs"
					? catalog.eggs.map(({ uuid, name }) => ({ uuid, label: name }))
					: [],
			saveSettings: async (value: any) => {
				saved = value;
				return value;
			},
		});
		await page.load();
		page.switchTab("egg-defaults");
		const add = (uuid: string) => {
			page.find("Select", "label", "create.egg").onChange(uuid);
			page.render();
			page.find("Button", "children", "configuration.addEggDefaults").onClick();
			page.render();
		};
		const overrideInput = (resource: string) => {
			const input = page
				.elements()
				.filter(
					(item) =>
						item.type === "NumberInput" &&
						item.props.label ===
							`common.${resource} — configuration.defaultValue`,
				)
				.at(-1);
			assert.ok(input);
			return input.props;
		};
		add(eggA);
		assert.equal(overrideInput("cpu").value, 200);
		overrideInput("cpu").onChange(75);
		page.render();
		overrideInput("memory").onChange(384);
		page.render();
		await page.find("Button", "children", "common.save").onClick();
		assert.equal(saved.egg_resource_defaults[eggA].cpu_default, 75);
		assert.equal(saved.egg_resource_defaults[eggA].memory_default_mib, 384);
		page.render();
		page.find("Button", "children", "common.remove").onClick();
		page.render();
		await page.find("Button", "children", "common.save").onClick();
		assert.equal(Object.keys(saved.egg_resource_defaults).length, 0);
		page.render();
		add(eggA);
		add(eggB);
		page.switchTab("general");
		page.find("MultiSelect", "label", "configuration.eggs").onChange([eggB]);
		page.render();
		await page.find("Button", "children", "common.save").onClick();
		assert.deepEqual(Object.keys(saved.egg_resource_defaults), [eggB]);
		page.render();
		page.switchTab("egg-defaults");
		assert.equal(
			page
				.elements()
				.some(
					(item) => item.type === "Text" && item.props.children === "Egg A",
				),
			false,
		);
		assert.equal(
			page
				.elements()
				.some(
					(item) => item.type === "Text" && item.props.children === "Egg B",
				),
			true,
		);
	});

	it("shows one tab at a time, retains edits, and saves all settings from either tab", async () => {
		const catalog = makeCatalog();
		const settings = settingsSchema.parse({
			enabled: true,
			allowed_egg_uuids: [eggA, eggB],
			allowed_location_uuids: [catalog.locations[0].uuid],
			per_server: catalog.per_server,
			fixed: catalog.fixed,
			global_quota: catalog.quota,
			role_quotas: {},
			user_quotas: {},
			egg_resource_defaults: {
				[eggA]: { cpu_default: 75, memory_default_mib: 384 },
			},
		});
		let loads = 0;
		let optionLoads = 0;
		const saves: any[] = [];
		const page = renderPage("./ConfigurationPage.tsx", {
			getSettings: async () => {
				loads++;
				return settings;
			},
			getOptions: async (kind: string) => {
				optionLoads++;
				return kind === "eggs"
					? catalog.eggs.map(({ uuid, name }) => ({ uuid, label: name }))
					: [];
			},
			saveSettings: async (value: any) => {
				saves.push(value);
				return value;
			},
		});
		await page.load();
		assert.equal(page.find("Tabs", "value", "general").keepMounted, false);
		assert.equal(
			page
				.elements()
				.some(
					(item) => item.type === "Select" && item.props.label === "create.egg",
				),
			false,
		);
		assert.equal(
			page.elements().filter((item) => item.type === "Tabs.Panel").length,
			1,
		);
		page
			.find("NumberInput", "label", "common.cpu — configuration.defaultValue")
			.onChange(225);
		page.render();
		page.switchTab("egg-defaults");
		assert.equal(
			page.elements().some((item) => item.type === "MultiSelect"),
			false,
		);
		assert.equal(
			page.find(
				"NumberInput",
				"label",
				"common.cpu — configuration.defaultValue",
			).value,
			75,
		);
		page
			.find("NumberInput", "label", "common.cpu — configuration.defaultValue")
			.onChange(85);
		page.render();
		page.switchTab("general");
		assert.equal(
			page.find(
				"NumberInput",
				"label",
				"common.cpu — configuration.defaultValue",
			).value,
			225,
		);
		page.switchTab("egg-defaults");
		assert.equal(
			page.find(
				"NumberInput",
				"label",
				"common.cpu — configuration.defaultValue",
			).value,
			85,
		);
		assert.equal(loads, 1);
		assert.equal(optionLoads, 4);
		assert.equal(saves.length, 0);
		assert.equal(
			page
				.elements()
				.filter(
					(item) =>
						item.type === "Button" && item.props.children === "common.save",
				).length,
			1,
		);
		await page.find("Button", "children", "common.save").onClick();
		assert.equal(saves[0].per_server.cpu_default, 225);
		assert.equal(saves[0].egg_resource_defaults[eggA].cpu_default, 85);
		page.render();
		page.switchTab("general");
		page.find("NumberInput", "label", "configuration.disk").onChange(20480);
		page.render();
		await page.find("Button", "children", "common.save").onClick();
		assert.equal(saves[1].fixed.disk_mib, 20480);
		assert.equal(saves[1].egg_resource_defaults[eggA].cpu_default, 85);
		assert.equal(loads, 1);
		assert.equal(optionLoads, 4);
	});

	it("keeps save errors and the save button visible when switching tabs", async () => {
		const catalog = makeCatalog();
		const settings = settingsSchema.parse({
			enabled: true,
			allowed_egg_uuids: [eggA],
			allowed_location_uuids: [catalog.locations[0].uuid],
			per_server: catalog.per_server,
			fixed: catalog.fixed,
			global_quota: catalog.quota,
			role_quotas: {},
			user_quotas: {},
		});
		const page = renderPage("./ConfigurationPage.tsx", {
			getSettings: async () => settings,
			getOptions: async () => [],
			saveSettings: async () => {
				throw new Error("Invalid resource default");
			},
		});
		await page.load();
		await page.find("Button", "children", "common.save").onClick();
		page.render();
		assert.ok(
			page.find("Alert", "children", "Error: Invalid resource default"),
		);
		page.switchTab("egg-defaults");
		assert.ok(
			page.find("Alert", "children", "Error: Invalid resource default"),
		);
		assert.ok(page.find("Button", "children", "common.save"));
	});
});
