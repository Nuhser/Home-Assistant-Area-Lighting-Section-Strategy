# Area Lighting Section Strategy (`custom:area-lighting`)

> [!WARNING]
> This repository is built around my setup using dynamic light groups with template lights (see [my blueprints](https://github.com/Nuhser/Home-Assistant-Blueprints)) and Home Assistant labels.
>
> If your setup differs, this strategy might not work as expected or at all.

A section strategy that builds a lighting section for one area. Pick an area and it generates:

- a header with buttons for `light.<slug>_lights` and `light.<slug>_decoration_lights`, shown only if those entities exist and are available,
- a **Lights** part with all available `light` entities of the area that carry the label `lights`,
- a **Decorations** part with all available `light` and `input_boolean` entities of the area that carry the label `string_lights`,
- a **Scenes** part with all scenes of the area.

`<slug>` is derived from the area **name** (for example "Lower Bathroom" becomes `lower_bathroom`), not from the area ID.

The section adapts to the screen size on its own: entity cards are generated in a desktop and a mobile variant, and the frontend shows the matching one (breakpoint 768 px). Do not put the light group entities themselves on the `lights` label, or they appear as tiles too.

## Installation

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=Nuhser&repository=Home-Assistant-Area-Lighting-Section-Strategy)

### Manually

1. In HACS, open the menu, choose **Custom repositories**, add this repository with the type **Dashboard**.
2. Download it and reload the browser.

## Usage

In a sections view, add a section via **Automatic section** under **Community sections**, or use YAML:

```yaml
sections:
  - strategy:
      type: custom:area-lighting
      area: kuche
      lights:
        order:
          - light.kitchen_ceiling
        entities:
          light.kitchen_ceiling:
            name: Decke
            icon: mdi:ceiling-light
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `area` | | Area ID. Required. |
| `slug` | derived from area name | Slug used for the light group entities. |
| `layout` | `auto` | `auto` (by screen size), `desktop` or `mobile`. |
| `title` | `Beleuchtung` | Section heading. |
| `icon` | `mdi:lightbulb-on-outline` | Section heading icon. |
| `column_span` | `2` | Column span of the section. |
| `header_buttons` | | Per button (`lights`, `decorations`): `hide`, `entity` (overrides the derived entity), `text`, `icon`. |
| `lights`, `decorations`, `scenes` | | Per group: `hide`, `heading`, `icon`, `label` (not for scenes), `order`, `entities`, `extra_entities`. |

Group options:

| Option | Description |
| --- | --- |
| `order` | Entity IDs in display order. Unlisted entities follow, sorted by name. |
| `entities` | Per-entity overrides by entity ID: `name`, `icon`, `hide`. |
| `extra_entities` | Entity IDs to show in addition to the ones found in the area. |

All options can be edited in the UI editor of the strategy. Entities are reordered with the arrow buttons.
