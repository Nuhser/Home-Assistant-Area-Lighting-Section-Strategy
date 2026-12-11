const STRATEGY_NAME = "area-lighting";

const DESKTOP_QUERY = "(min-width: 768px)";
const MOBILE_QUERY = "(max-width: 767px)";

const UNAVAILABLE_STATES = ["unavailable", "unknown"];

const GROUP_KEYS = ["lights", "decorations", "scenes"];

const GROUPS = {
    lights: { domains: ["light"], labeled: true },
    decorations: { domains: ["light", "input_boolean"], labeled: true },
    scenes: { domains: ["scene"], labeled: false },
};

// Light groups are named after the area slug, e.g. light.<slug>_lights.
const HEADER_BUTTON_SUFFIX = {
    lights: "lights",
    decorations: "decoration_lights",
};

const DEFAULTS = {
    area: undefined,
    slug: undefined,
    layout: "auto",
    title: "Beleuchtung",
    icon: "mdi:lightbulb-on-outline",
    column_span: 2,
    header_buttons: {
        lights: { icon: "mdi:lightbulb-group", text: "Alle Lichter", hide: false },
        decorations: { icon: "mdi:string-lights", text: "Dekoration", hide: false },
    },
    lights: {
        heading: "Lichter",
        icon: "mdi:ceiling-light-outline",
        label: "lights",
    },
    decorations: {
        heading: "Dekoration",
        icon: "mdi:string-lights",
        label: "string_lights",
    },
    scenes: {
        heading: "Szenen",
        icon: "mdi:palette-outline",
    },
};

const GROUP_DEFAULTS = {
    hide: false,
    order: [],
    entities: {},
    extra_entities: [],
};

// Explicit undefined values must not shadow defaults.
const withoutUndefined = (obj) =>
    Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined));

const resolveConfig = (rawConfig) => {
    const input = withoutUndefined(rawConfig ?? {});
    const merge = (defaults, override) => ({
        ...defaults,
        ...withoutUndefined(override ?? {}),
    });
    return {
        ...DEFAULTS,
        ...input,
        header_buttons: Object.fromEntries(
            Object.entries(DEFAULTS.header_buttons).map(([key, defaults]) => [
                key,
                merge(defaults, input.header_buttons?.[key]),
            ])
        ),
        ...Object.fromEntries(
            GROUP_KEYS.map((key) => [
                key,
                merge({ ...GROUP_DEFAULTS, ...DEFAULTS[key] }, input[key]),
            ])
        ),
    };
};

const isAvailable = (hass, entityId) => {
    const state = hass.states[entityId];
    if (state === undefined) return false;
    // A scene that was never activated reports "unknown".
    if (entityId.startsWith("scene.")) return state.state !== "unavailable";
    return !UNAVAILABLE_STATES.includes(state.state);
};

// "Lower Bathroom" -> "lower_bathroom"
const slugify = (text) =>
    text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");

const areaOf = (config, hass) => (config.area ? hass.areas?.[config.area] : undefined);

// The area ID is an old name; light groups use the slug of the current area name.
const areaSlug = (config, area) => config.slug || slugify(area.name);

const entityAreaId = (hass, entity) =>
    entity.area_id || hass.devices?.[entity.device_id]?.area_id;

const friendlyName = (hass, entityId) =>
    hass.states[entityId]?.attributes?.friendly_name ?? hass.entities?.[entityId]?.name ?? entityId;

const domainOf = (entityId) => entityId.split(".")[0];

// Stable: items missing from `order` keep their incoming relative order, after the listed ones.
const sortByOrder = (items, order) => {
    const rank = (id) => {
        const index = order.indexOf(id);
        return index < 0 ? order.length : index;
    };
    return [...items].sort((a, b) => rank(a) - rank(b));
};

// `all` also returns unavailable and user-hidden entities, as needed by the editor.
const groupEntityIds = (config, hass, key, all = false) => {
    const group = config[key];
    const spec = GROUPS[key];
    const area = areaOf(config, hass);

    const found = area
        ? Object.values(hass.entities ?? {})
            .filter(
                (entity) =>
                    spec.domains.includes(domainOf(entity.entity_id)) &&
                    !entity.hidden &&
                    !entity.entity_category &&
                    entityAreaId(hass, entity) === area.area_id &&
                    (!spec.labeled ||
                        (group.label && entity.labels?.includes(group.label)))
            )
            .map((entity) => entity.entity_id)
        : [];

    const ids = [...new Set([...found, ...group.extra_entities])]
        .filter((id) => all || (isAvailable(hass, id) && !group.entities[id]?.hide))
        .sort((a, b) => friendlyName(hass, a).localeCompare(friendlyName(hass, b)));
    return sortByOrder(ids, group.order);
};

const headerButtonEntity = (config, area, key) =>
    config.header_buttons[key].entity ||
    `light.${areaSlug(config, area)}_${HEADER_BUTTON_SUFFIX[key]}`;

const visibleHeaderButtons = (config, hass, area) =>
    Object.keys(HEADER_BUTTON_SUFFIX)
        .filter((key) => !config.header_buttons[key].hide)
        .map((key) => ({ key, entity: headerButtonEntity(config, area, key) }))
        .filter(({ entity }) => hass.states[entity] !== undefined);

const trackedEntityIds = (config, hass) => {
    const area = areaOf(config, hass);
    if (!area) return [];
    return [
        ...Object.keys(HEADER_BUTTON_SUFFIX).map((key) => headerButtonEntity(config, area, key)),
        ...GROUP_KEYS.flatMap((key) => groupEntityIds(config, hass, key, true)),
    ];
};

const buildHeader = (config, hass, area) => {
    const badges = visibleHeaderButtons(config, hass, area).map(({ key, entity }) => {
        const button = config.header_buttons[key];
        return {
            type: "button",
            icon: button.icon,
            text: button.text,
            color: "accent",
            tap_action: {
                action: "perform-action",
                perform_action: "light.toggle",
                target: { entity_id: entity },
                data: { transition: 1 },
            },
            visibility: [
                {
                    condition: "not",
                    conditions: [
                        {
                            condition: "state",
                            entity_id: entity,
                            state: UNAVAILABLE_STATES,
                        },
                    ],
                },
            ],
        };
    });

    return {
        type: "heading",
        heading: config.title,
        heading_style: "title",
        icon: config.icon,
        ...(badges.length ? { badges } : {}),
    };
};

const buildEntityCard = (key, entityId, override, variant) => {
    const common = {
        entity: entityId,
        ...(override.name ? { name: override.name } : {}),
        ...(override.icon ? { icon: override.icon } : {}),
    };

    if (key === "scenes") {
        return variant === "desktop"
            ? {
                type: "button",
                ...common,
                show_name: true,
                show_icon: true,
                show_state: false,
                tap_action: { action: "toggle" },
            }
            : {
                type: "tile",
                ...common,
                hide_state: true,
                vertical: false,
                tap_action: { action: "toggle" },
                hold_action: { action: "more-info" }
            };
    }

    const feature =
        domainOf(entityId) === "light" && key !== "decorations" ? { type: "light-brightness" } : { type: "toggle" };

    return {
        type: "tile",
        ...common,
        vertical: false,
        features: [feature],
        ...(variant === "desktop"
            ? { features_position: "bottom" }
            : { features_position: "inline", grid_options: { columns: "full", rows: 1 } }),
    };
};

const VISIBILITY = {
    desktop: [{ condition: "screen", media_query: DESKTOP_QUERY }],
    mobile: [{ condition: "screen", media_query: MOBILE_QUERY }],
};

const buildGroup = (config, hass, key) => {
    const group = config[key];
    if (group.hide) return [];
    const ids = groupEntityIds(config, hass, key);
    if (!ids.length) return [];

    // "auto" emits both layouts; the frontend shows the one matching the screen.
    const variants = config.layout === "auto" ? ["desktop", "mobile"] : [config.layout];
    const cards = ids.flatMap((id) =>
        variants.map((variant) => ({
            ...buildEntityCard(key, id, group.entities[id] ?? {}, variant),
            ...(config.layout === "auto" ? { visibility: VISIBILITY[variant] } : {}),
        }))
    );

    return [
        {
            type: "heading",
            heading: group.heading,
            heading_style: "subtitle",
            ...(group.icon ? { icon: group.icon } : {}),
        },
        ...cards,
    ];
};

class AreaLightingSectionStrategy extends HTMLElement {
    static async generate(rawConfig, hass) {
        const config = resolveConfig(rawConfig);
        const area = areaOf(config, hass);

        if (!area) {
            return {
                type: "grid",
                column_span: config.column_span,
                cards: [
                    {
                        type: "markdown",
                        content: "Select an area in the section settings.",
                    },
                ],
            };
        }

        return {
            type: "grid",
            column_span: config.column_span,
            cards: [
                buildHeader(config, hass, area),
                ...GROUP_KEYS.flatMap((key) => buildGroup(config, hass, key)),
            ],
        };
    }

    // Replaces the default registry trigger, so registries are compared here too.
    static shouldRegenerate(rawConfig, oldHass, newHass) {
        if (
            ["areas", "devices", "entities", "labels"].some(
                (key) => oldHass[key] !== newHass[key]
            )
        ) {
            return true;
        }
        const config = resolveConfig(rawConfig);
        return trackedEntityIds(config, newHass).some(
            (entityId) => isAvailable(oldHass, entityId) !== isAvailable(newHass, entityId)
        );
    }

    static getStubConfig(hass) {
        const entity = Object.values(hass.entities ?? {}).find(
            (candidate) =>
                candidate.entity_id.startsWith("light.") &&
                candidate.labels?.includes(DEFAULTS.lights.label) &&
                entityAreaId(hass, candidate)
        );
        return {
            type: `custom:${STRATEGY_NAME}`,
            ...(entity ? { area: entityAreaId(hass, entity) } : {}),
        };
    }

    static getConfigElement() {
        return document.createElement(`${STRATEGY_NAME}-strategy-editor`);
    }
}

const LAYOUT_OPTIONS = [
    { value: "auto", label: "Automatic (by screen size)" },
    { value: "desktop", label: "Desktop only" },
    { value: "mobile", label: "Mobile only" },
];

const GLOBAL_SCHEMA = [
    { name: "area", selector: { area: {} } },
    { name: "slug", selector: { text: {} } },
    { name: "layout", selector: { select: { mode: "dropdown", options: LAYOUT_OPTIONS } } },
    { name: "title", selector: { text: {} } },
    { name: "icon", selector: { icon: {} } },
    { name: "column_span", selector: { number: { min: 1, max: 4, mode: "box" } } },
];

const BUTTON_SCHEMA = [
    { name: "hide", selector: { boolean: {} } },
    { name: "entity", selector: { entity: { domain: "light" } } },
    { name: "text", selector: { text: {} } },
    { name: "icon", selector: { icon: {} } },
];

const groupSchema = (key) => [
    { name: "hide", selector: { boolean: {} } },
    { name: "heading", selector: { text: {} } },
    { name: "icon", selector: { icon: {} } },
    ...(GROUPS[key].labeled ? [{ name: "label", selector: { label: {} } }] : []),
];

const ENTITY_SCHEMA = [
    { name: "hide", selector: { boolean: {} } },
    { name: "name", selector: { text: {} } },
    { name: "icon", selector: { icon: {} } },
];

const EDITOR_LABELS = {
    area: "Area",
    slug: "Slug of light groups (empty = derived from area name)",
    layout: "Layout",
    title: "Title",
    icon: "Icon",
    column_span: "Column span",
    hide: "Hide",
    entity: "Light group entity (empty = derived from slug)",
    text: "Text",
    heading: "Heading",
    label: "Label",
    name: "Name (empty = original)",
};

const GLOBAL_KEYS = ["area", "slug", "layout", "title", "icon", "column_span"];
const BUTTON_KEYS = ["hide", "entity", "text", "icon"];
const GROUP_FORM_KEYS = ["hide", "heading", "icon", "label"];
const ENTITY_KEYS = ["hide", "name", "icon"];

const GROUP_PANEL_NAMES = {
    lights: "Lights",
    decorations: "Decorations",
    scenes: "Scenes",
};

const BUTTON_PANEL_NAMES = {
    lights: "All lights button",
    decorations: "Decoration lights button",
};

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Booleans are stored as `true` or not at all.
const pick = (obj, keys) =>
    Object.fromEntries(
        keys.map((key) => [key, key === "hide" ? obj[key] || undefined : obj[key]])
    );

// Keeps only the keys whose value differs between the old and new form state.
const changedKeys = (keys, previous, next) => {
    const before = pick(previous, keys);
    return Object.fromEntries(
        Object.entries(pick(next, keys)).filter(([key, value]) => !sameJson(before[key], value))
    );
};

const nonEmpty = (obj) => (Object.keys(obj).length ? obj : undefined);

const ARROW_UP_PATH = "M13,20H11V8L5.5,13.5L4.08,12.08L12,4.16L19.92,12.08L18.5,13.5L13,8V20Z";
const ARROW_DOWN_PATH = "M11,4H13V16L18.5,10.5L19.92,11.92L12,19.84L4.08,11.92L5.5,10.5L11,16V4Z";

const moveIndex = (list, index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
};

class AreaLightingStrategyEditor extends HTMLElement {
    _expanded = new Set(["general"]);

    setConfig(config) {
        this._config = config;
        this._build();
        this._sync();
    }

    set hass(hass) {
        this._hass = hass;
        const wasBuilt = this._built;
        this._build();
        if (!wasBuilt) this._sync();
        for (const { form } of this._allForms()) form.hass = hass;
    }

    _allForms() {
        return [
            ...(this._forms ?? []),
            ...Object.values(this._groups ?? {}).flatMap((group) => [
                group.main,
                group.add,
                ...group.entityForms,
            ]),
        ];
    }

    _emit(patch) {
        const config = withoutUndefined({ ...this._config, ...patch });
        this._config = config;
        this.dispatchEvent(
            new CustomEvent("config-changed", {
                detail: { config },
                bubbles: true,
                composed: true,
            })
        );
    }

    // Merges `patch` into the object stored under `key`; drops the key when it ends up empty.
    _patchObject(key, patch) {
        const next = withoutUndefined({ ...(this._config[key] ?? {}), ...patch });
        this._emit({ [key]: nonEmpty(next) });
    }

    _patchButton(key, patch) {
        const buttons = this._config.header_buttons ?? {};
        const next = withoutUndefined({ ...(buttons[key] ?? {}), ...patch });
        this._emit({
            header_buttons: nonEmpty(withoutUndefined({ ...buttons, [key]: nonEmpty(next) })),
        });
    }

    _patchEntity(groupKey, entityId, patch) {
        const entities = this._config[groupKey]?.entities ?? {};
        const next = withoutUndefined({ ...(entities[entityId] ?? {}), ...patch });
        this._patchObject(groupKey, {
            entities: nonEmpty(withoutUndefined({ ...entities, [entityId]: nonEmpty(next) })),
        });
    }

    _createForm(parent, schema, getData, onChange) {
        const form = document.createElement("ha-form");
        form.schema = schema;
        form.computeLabel = (item) => EDITOR_LABELS[item.name] ?? item.name;
        form.hass = this._hass;
        form.addEventListener("value-changed", (ev) => {
            ev.stopPropagation();
            onChange(ev.detail.value, getData());
        });
        parent.appendChild(form);
        return { form, getData };
    }

    _createPanel(parent, header, key) {
        const panel = document.createElement("ha-expansion-panel");
        panel.outlined = true;
        panel.header = header;
        panel.expanded = this._expanded.has(key);
        panel.style.display = "block";
        panel.style.marginTop = "8px";
        panel.addEventListener("expanded-changed", (ev) => {
            ev.stopPropagation();
            if (ev.detail.expanded) this._expanded.add(key);
            else this._expanded.delete(key);
        });
        parent.appendChild(panel);
        return panel;
    }

    // Returns the element to fill; `onMove(delta)` is called by the arrow buttons.
    _createRow(parent, index, count, onMove) {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;align-items:center;gap:4px;margin-top:8px";
        const body = document.createElement("div");
        body.style.cssText = "flex:1;min-width:0";
        row.appendChild(body);

        for (const [path, label, delta, disabled] of [
            [ARROW_UP_PATH, "Move up", -1, index === 0],
            [ARROW_DOWN_PATH, "Move down", 1, index === count - 1],
        ]) {
            const button = document.createElement("ha-icon-button");
            button.path = path;
            button.label = label;
            button.disabled = disabled;
            button.addEventListener("click", () => onMove(delta));
            row.appendChild(button);
        }
        parent.appendChild(row);
        return body;
    }

    _build() {
        if (this._built || !this._hass || !this._config) return;
        this._built = true;
        this._forms = [];
        this._groups = {};

        const general = this._createPanel(this, "General", "general");
        this._forms.push(
            this._createForm(
                general,
                GLOBAL_SCHEMA,
                () => pick(resolveConfig(this._config), GLOBAL_KEYS),
                (value, previous) => this._emit(changedKeys(GLOBAL_KEYS, previous, value))
            )
        );

        const buttons = this._createPanel(this, "Header buttons", "buttons");
        for (const key of Object.keys(HEADER_BUTTON_SUFFIX)) {
            const panel = this._createPanel(buttons, BUTTON_PANEL_NAMES[key], `button:${key}`);
            this._forms.push(
                this._createForm(
                    panel,
                    BUTTON_SCHEMA,
                    () => resolveConfig(this._config).header_buttons[key],
                    (value, previous) =>
                        this._patchButton(key, changedKeys(BUTTON_KEYS, previous, value))
                )
            );
        }

        for (const key of GROUP_KEYS) this._buildGroup(key);
    }

    _buildGroup(key) {
        const panel = this._createPanel(this, GROUP_PANEL_NAMES[key], `group:${key}`);
        const entry = { ids: undefined, entityForms: [], headers: [] };
        this._groups[key] = entry;

        entry.main = this._createForm(
            panel,
            groupSchema(key),
            () => pick(resolveConfig(this._config)[key], GROUP_FORM_KEYS),
            (value, previous) =>
                this._patchObject(key, changedKeys(GROUP_FORM_KEYS, previous, value))
        );

        entry.list = document.createElement("div");
        panel.appendChild(entry.list);

        entry.add = this._createForm(
            panel,
            [{ name: "add", selector: { entity: { domain: GROUPS[key].domains } } }],
            () => ({}),
            (value) => {
                const id = value.add;
                const extras = this._config[key]?.extra_entities ?? [];
                if (id && !extras.includes(id)) {
                    this._patchObject(key, { extra_entities: [...extras, id] });
                }
            }
        );
        entry.add.form.computeLabel = () => "Add entity manually";
    }

    _renderEntities(key, config, ids) {
        const entry = this._groups[key];
        entry.ids = JSON.stringify(ids);
        entry.list.replaceChildren();
        entry.entityForms = [];
        entry.headers = [];

        ids.forEach((id, index) => {
            const body = this._createRow(entry.list, index, ids.length, (delta) =>
                this._patchObject(key, { order: moveIndex(ids, index, delta) })
            );
            const header = () =>
                resolveConfig(this._config)[key].entities[id]?.name ||
                friendlyName(this._hass, id);
            const panel = this._createPanel(body, header(), `entity:${key}:${id}`);
            panel.style.marginTop = "0";
            entry.headers.push({ panel, header });

            const form = this._createForm(
                panel,
                ENTITY_SCHEMA,
                () => ({ ...(resolveConfig(this._config)[key].entities[id] ?? {}) }),
                (value, previous) =>
                    this._patchEntity(key, id, changedKeys(ENTITY_KEYS, previous, value))
            );
            entry.entityForms.push(form);

            if (config[key].extra_entities.includes(id)) {
                const remove = document.createElement("ha-button");
                remove.textContent = "Remove entity";
                remove.addEventListener("click", () =>
                    this._patchObject(key, {
                        extra_entities: nonEmpty(
                            this._config[key].extra_entities.filter((other) => other !== id)
                        ),
                    })
                );
                panel.appendChild(remove);
            }
        });
    }

    _sync() {
        if (!this._built) return;
        const config = resolveConfig(this._config);

        for (const key of GROUP_KEYS) {
            const entry = this._groups[key];
            const ids = groupEntityIds(config, this._hass, key, true);
            if (entry.ids !== JSON.stringify(ids)) this._renderEntities(key, config, ids);
            for (const { panel, header } of entry.headers) panel.header = header();
        }

        for (const { form, getData } of this._allForms()) form.data = getData();
    }
}

customElements.define(`ll-strategy-section-${STRATEGY_NAME}`, AreaLightingSectionStrategy);
customElements.define(`${STRATEGY_NAME}-strategy-editor`, AreaLightingStrategyEditor);

window.customStrategies = window.customStrategies || [];
window.customStrategies.push({
    type: STRATEGY_NAME,
    strategyType: "section",
    name: "Area lighting",
    description: "Lights, decorations and scenes of one area, adapting to the screen size.",
});
