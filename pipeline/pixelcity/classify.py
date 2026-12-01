"""What kind of building each one is, how tall it really is, and what it is made of.

The form of a building decides most of this: how many levels, how big the footprint, what shape.
Tags decide the rest where they exist (a school, a factory, a station). A few places have a look of their own
and override the form for low buildings: in Hangzhou the white walls and dark tiles of the historic quarters
around West Lake and the canal. Which places is the city's to say: the circles of its city.json ("look").
"""
import numpy
import shapely

from .city import TILE_M
from .bake import TERRAIN_CELLS, surface

# archetypes; the app uses the same numbers
JIANGNAN, WALKUP, FARMHOUSE, TOWER, OFFICE, INDUSTRIAL, PUBLIC, TEMPLE, STATION, SHED = range(1, 11)
ARCHETYPE_NAMES = {JIANGNAN: "江南民居", WALKUP: "老式多层", FARMHOUSE: "城中村农居", TOWER: "高层住宅", OFFICE: "写字楼商业",
                   INDUSTRIAL: "厂房", PUBLIC: "公共建筑", TEMPLE: "寺庙园林", STATION: "交通设施", SHED: "附属小房"}
ROOF_FLAT, ROOF_GABLE, ROOF_HIP, ROOF_SAW, ROOF_GREAT = range(5)      # a great hip roof: a temple hall's, higher and needing less of a rectangle

# storey heights in metres by archetype; a level count and a height describe the same building through these
FLOOR_M = {JIANGNAN: 3.2, WALKUP: 2.9, FARMHOUSE: 3.1, TOWER: 2.95, OFFICE: 3.9, INDUSTRIAL: 5.5, PUBLIC: 3.8, TEMPLE: 9.0, STATION: 8.0, SHED: 2.6}

TEMPLE_BUILDINGS = {"temple", "pagoda", "shrine", "monastery", "religious", "church", "cathedral", "mosque", "religious_building", "stupa", "pavilion"}
# a hall of a temple by its name: most of Lingyin's halls are mapped as plain buildings called 济公殿, 华严殿...
HALL_NAMES = ("殿", "禅堂", "经堂", "戒堂", "念佛堂", "钟楼", "鼓楼")
# temple grounds where OSM names only the place and leaves the halls unnamed: there a building with nothing
# said about it is a hall. Which grounds is the city's to say ("templeGrounds" in its city.json).
# what a building is said to be, when it is said to be something other than a hall
NOT_HALLS = {"apartments", "residential", "house", "detached", "terrace", "dormitory", "hotel", "commercial", "retail", "office", "school", "kindergarten",
             "university", "college", "hospital", "civic", "public", "government", "industrial", "warehouse", "garage", "garages", "shed", "hut", "parking"}
# roof shapes someone walked past and wrote down (OSM roof:shape), and the roof they give; and roof:colour
PITCHED_ROOFS = {"gabled": ROOF_GABLE, "hipped": ROOF_HIP, "pyramidal": ROOF_HIP, "half-hipped": ROOF_HIP, "half_hipped": ROOF_HIP, "hip_and_gable": ROOF_HIP}
ROOF_COLOURS = {"black": "tile_dark", "dark": "tile_dark", "grey": "tile_grey", "gray": "tile_grey", "slate": "tile_slate", "orange": "tile_red",
                "red": "tile_red", "brown": "tile_brown", "white": "tile_white"}
STATION_BUILDINGS = {"train_station", "transportation", "station", "terminal", "airport", "hangar", "aerodrome"}
SHED_BUILDINGS = {"garage", "garages", "shed", "hut", "carport", "roof", "service", "toilets", "parking", "storage", "outbuilding", "cabin", "container", "tent"}
INDUSTRIAL_BUILDINGS = {"industrial", "warehouse", "factory", "manufacture", "storage_tank", "hangar", "depot", "cold_storage", "processing_plant", "water_tower"}
PUBLIC_AMENITIES = {"school", "university", "college", "kindergarten", "hospital", "clinic", "theatre", "library", "townhall", "courthouse", "police", "fire_station",
                    "events_venue", "exhibition_centre", "conference_centre", "arts_centre", "community_centre", "social_facility", "research_institute", "prison",
                    "public_building", "ranger_station", "monastery", "marketplace"}
PUBLIC_BUILDINGS = {"civic", "public", "government", "hospital", "school", "university", "kindergarten", "college", "church", "cathedral", "mosque", "temple", "stadium"}
COMMERCIAL_BUILDINGS = {"commercial", "retail", "office", "hotel", "supermarket", "mall", "department_store"}
COMMERCIAL_USES = {"shop", "office", "hotel"}

# places with a look of their own are circles in the city's definition ("historic", "tea", "modern" in its
# city.json), each a centre, a radius, and what else that kind asks for:
#   historic  ...  and whether it is a village. JIANGNAN applies to low buildings inside. In a village the houses
#                are low whatever the height data says: the heights there come from the satellite data set, whose
#                error is a few storeys.
#   tea       the tea hills: the satellite land-cover map reads the terraces of tea bushes as trees. There the
#             "trees" are drawn as tea, and few real trees are put among them.
#   modern    glass and steel clusters: OFFICE is preferred for tall buildings inside
# the city's look also says two things of the whole city:
#   eastAsia    whether the city's temples and shrines are East Asian ones (a hall under one great roof). In a
#               city of the west a church is a public building of stone; the spire is the page's to build.
#   houseStyle  what the low houses of the historic quarters are made of: "jiangnan" (white walls, dark tiles),
#               "japan" (the plaster and dark tiles of a shitamachi), "brownstone" (the brick rowhouses of New York).
VILLAGE_LEVELS = 3          # no house in a village has more storeys, unless OSM itself says so
TRUSTED_SOURCES = ("osm:height", "osm:levels")
WESTERN_WORSHIP = {"church", "cathedral", "mosque", "religious"}   # not a hall under a great roof in the west


def circles(city, kind):
    """The circles of one kind of place in the city's definition (cities/<id>/city.json, "look"): each {x, y, radius
    in metres, and whatever else that kind says}, in world metres."""
    out = []
    for circle in city.look.get(kind, ()):
        x, y = city.project(*circle["at"])
        out.append({**circle, "x": float(x), "y": float(y), "radius": circle["radius"] * 1000})
    return out


def _zone_masks(city, cx, cy):
    """(is historic, is modern, is in a village of the historic kind) for building centroids in world metres."""
    historic = numpy.zeros(len(cx), dtype=bool)
    modern = numpy.zeros(len(cx), dtype=bool)
    village = numpy.zeros(len(cx), dtype=bool)
    for circle in circles(city, "modern"):
        modern |= numpy.hypot(cx - circle["x"], cy - circle["y"]) <= circle["radius"]
    for circle in circles(city, "historic"):
        inside = numpy.hypot(cx - circle["x"], cy - circle["y"]) <= circle["radius"]
        historic |= inside
        village |= inside & circle["village"]
    return historic, modern, village


def in_tea_zones(city, cx, cy):
    """-> which of these points (world metres) lie in the tea hills."""
    tea = numpy.zeros(len(cx), dtype=bool)
    for circle in circles(city, "tea"):
        tea |= numpy.hypot(cx - circle["x"], cy - circle["y"]) <= circle["radius"]
    return tea


def in_temple_grounds(city, cx, cy):
    """-> which of these points (world metres) lie in a temple's grounds (the city's "templeGrounds")."""
    inside = numpy.zeros(len(cx), dtype=bool)
    for circle in circles(city, "templeGrounds"):
        inside |= numpy.hypot(cx - circle["x"], cy - circle["y"]) <= circle["radius"]
    return inside


def in_historic_villages(city, cx, cy):
    """-> which of these points (world metres) lie in a village of the historic kind."""
    village = numpy.zeros(len(cx), dtype=bool)
    for circle in circles(city, "historic"):
        if circle["village"]:
            village |= numpy.hypot(cx - circle["x"], cy - circle["y"]) <= circle["radius"]
    return village


# the blocks the map itself knows about (OSM land polygons): a factory zone, a shopping district, a
# campus, a hospital ground. Which a building stands in decides what kind it is when the map says
# nothing about the building itself — the same real-world consistency the look circles bring, but
# from where the map draws the blocks instead of where the city's definition circles them.
BLOCK_KINDS = ("industrial", "commerce", "campus", "hospital")
INDUSTRIAL_LANDUSE = ("industrial", "port", "railway", "brownfield", "landfill", "quarry", "garages")
COMMERCE_LANDUSE = ("commercial", "retail", "office")
CAMPUS_AMENITY = ("school", "university", "college", "kindergarten", "research_institute")
HOSPITAL_AMENITY = ("hospital", "clinic")


def block_masks(land, cx, cy):
    """-> {kind: which of these points (world metres) lie in a mapped block of that kind}."""
    out = {kind: numpy.zeros(len(cx), dtype=bool) for kind in BLOCK_KINDS}
    if not land:
        return out
    unions = {kind: shapely.union_all(polys) for kind, polys in _block_polygons(land).items()}
    for kind, union in unions.items():
        out[kind] = shapely.contains_xy(union, cx, cy)
    return out


def _block_polygons(land):
    """The land polygons of each block kind, grouped once."""
    groups = {kind: [] for kind in BLOCK_KINDS}
    for geom, tags in land:
        use, amenity = tags.get("landuse"), tags.get("amenity")
        if use in INDUSTRIAL_LANDUSE:
            groups["industrial"].append(geom)
        elif use in COMMERCE_LANDUSE:
            groups["commerce"].append(geom)
        elif amenity in CAMPUS_AMENITY:
            groups["campus"].append(geom)
        elif amenity in HOSPITAL_AMENITY:
            groups["hospital"].append(geom)
    return {kind: polys for kind, polys in groups.items() if polys}


def classify(city, buildings, terrain, terrain_info, landmarks=None, land=None, log=print):
    """Fill in archetype, levels, height, floor height, roof, colours and base elevation for every building.
    `land`: the city's mapped land polygons (osm_extract's layer), for the block kinds a factory zone or a
    shopping district is known by; without them the look circles and the form decide alone."""
    geoms = numpy.asarray([b["geom"] for b in buildings], dtype=object)
    centres = shapely.centroid(geoms)
    cx, cy = shapely.get_x(centres), shapely.get_y(centres)
    area = shapely.area(geoms)
    historic, modern, village = _zone_masks(city, cx, cy)
    grounds = in_temple_grounds(city, cx, cy)
    blocks = block_masks(land, cx, cy)
    # the ground as the app draws it: a building stands on the mesh, and on a slope its base is the lowest
    # ground around its outline, half a metre lower, so that no gap shows under its walls
    on_ground = surface(terrain, terrain_info, TILE_M / TERRAIN_CELLS)
    bounds = shapely.bounds(geoms)
    around = on_ground(numpy.column_stack([bounds[:, 0], bounds[:, 2], bounds[:, 0], bounds[:, 2], cx]),
                       numpy.column_stack([bounds[:, 1], bounds[:, 1], bounds[:, 3], bounds[:, 3], cy]))
    ground = around[:, 4]
    base = around.min(axis=1) - 0.5
    hull_share = shapely.area(shapely.convex_hull(geoms)) / numpy.maximum(area, 1)

    counts = {}
    capped = 0
    halls = 0
    pitched = 0
    east_asia = city.look.get("eastAsia", True)
    house = city.look.get("houseStyle", "jiangnan")
    temple_kinds = TEMPLE_BUILDINGS if east_asia else TEMPLE_BUILDINGS - WESTERN_WORSHIP
    for n, b in enumerate(buildings):
        tags, seed = b["tags"], n % 251
        kind = tags.get("building", "yes")
        name = str(tags.get("name", ""))
        amenity, use = tags.get("amenity"), tags.get("shop") or tags.get("office")
        levels = b.get("levels")
        metres = b.get("height")
        if kind in temple_kinds or (east_asia and (amenity == "place_of_worship" or tags.get("religion") or tags.get("historic") in TEMPLE_BUILDINGS)) \
                or name.endswith(HALL_NAMES) \
                or (grounds[n] and kind not in NOT_HALLS and not (amenity or use) and not name):
            archetype = TEMPLE
        elif not east_asia and (amenity == "place_of_worship" or tags.get("religion") or kind in WESTERN_WORSHIP):
            archetype = PUBLIC        # a church of the west: stone, and the spire is drawn by the page
        elif kind in STATION_BUILDINGS or amenity in ("bus_station", "ferry_terminal"):
            archetype = STATION
        elif kind in SHED_BUILDINGS and not (levels and levels >= 2):
            archetype = SHED
        elif kind in INDUSTRIAL_BUILDINGS:
            archetype = INDUSTRIAL
        elif amenity in PUBLIC_AMENITIES or kind in PUBLIC_BUILDINGS or tags.get("tourism") in ("museum", "attraction", "gallery"):
            archetype = PUBLIC
        elif use in COMMERCIAL_USES or kind in COMMERCIAL_BUILDINGS:
            archetype = OFFICE
        else:
            archetype = _by_form(levels, metres, area[n], hull_share[n], historic[n], modern[n], ground[n])
        floor = FLOOR_M[archetype]

        # levels and height describe one building: settle them together
        given = metres                                  # the height as mapped or measured, before the storeys take over
        if levels is None and metres is not None:
            levels = max(1, round(metres / floor))
        if levels is None:
            levels = _guess_levels(archetype, area[n], tags)
            b["height_source"] = "inferred"
        levels = _plausible(archetype, levels)
        metres = levels * floor
        if archetype == SHED:
            metres = min(metres, 6.0)
        if archetype == TEMPLE:
            if kind == "pagoda" or b["height_source"] in TRUSTED_SOURCES:
                if given is not None:
                    levels, metres = max(1, round(given / floor)), given     # the height stands as mapped; the storeys follow it
            else:
                # a hall is one tall storey under a great roof, two for a bell tower or a loft. The height data
                # set reads the roof and the steps up to it and calls it five storeys of flats.
                levels = 2 if name.endswith(("楼", "阁")) else 1
                metres = 2 * floor if levels == 2 else (14.0 if "大雄宝殿" in name else floor)
                b["height_source"], b["temple_hall"] = "inferred", True
                halls += 1
        # a pitched roof written down on the spot makes the building a house under that roof; the height data
        # set, reading the slope of it, calls the same house fourteen storeys
        osm_roof = PITCHED_ROOFS.get(str(tags.get("roof:shape", "")).lower())
        if osm_roof is not None and b["height_source"] not in TRUSTED_SOURCES and archetype != TEMPLE:
            levels = 1 if area[n] < 120 else 2
            metres = levels * FLOOR_M[JIANGNAN]
            archetype = JIANGNAN
            b["height_source"], b["osm_roof"] = "inferred", True
            pitched += 1
        if village[n] and levels > VILLAGE_LEVELS and b["height_source"] not in TRUSTED_SOURCES and not (archetype == TEMPLE and kind == "pagoda"):
            # a tea farmer's house is two or three storeys; the data set's height for it is not to be trusted
            levels = VILLAGE_LEVELS
            b["height_source"], b["village_cap"] = "inferred", True
            capped += 1
            if archetype in (WALKUP, TOWER, FARMHOUSE, OFFICE) and historic[n]:
                archetype = JIANGNAN          # and so it is a house of the village kind, white walls and dark tiles
            floor = FLOOR_M[archetype]
            metres = levels * floor
        # the block a building stands in says what it is when the map says nothing about the building: a
        # factory zone's tall box is a plant hall, a shopping district's mid-rise is a shop building, a
        # campus or hospital ground's tower is a faculty block or a ward. A height the map gave itself
        # stays (a plant hall that tall stands); inferred heights come down to what the block can have.
        block = next((kind for kind in BLOCK_KINDS if blocks[kind][n]), "")
        if block == "industrial" and archetype in (WALKUP, FARMHOUSE, TOWER, OFFICE) and area[n] > 250 \
                and not name.endswith(HALL_NAMES):
            archetype = INDUSTRIAL
            if b["height_source"] == "inferred":
                levels = min(levels, 2)
            floor, metres = FLOOR_M[archetype], levels * floor
        elif block == "commerce" and archetype in (WALKUP, FARMHOUSE) and levels >= 4:
            archetype = OFFICE                       # a shop building over the street's shops
            floor, metres = FLOOR_M[archetype], levels * floor
        elif block in ("campus", "hospital") and archetype in (TOWER, OFFICE) and b["height_source"] == "inferred":
            archetype = PUBLIC
            levels = min(levels, 7 if block == "campus" else 14)
            floor, metres = FLOOR_M[archetype], levels * floor

        roof, wall, roof_colour, colours = _materials(archetype, levels, area[n], historic[n], modern[n], seed, tags)
        if osm_roof is not None:
            roof = osm_roof
            roof_colour = ROOF_COLOURS.get(str(tags.get("roof:colour", "")).lower(), roof_colour)
        b.update(archetype=archetype, levels=int(levels), height=float(metres), floor=floor, roof=roof, wall=wall,
                 roof_colour=roof_colour, colours=colours, seed=seed, base=float(base[n]), historic=bool(historic[n]),
                 block=block)
        counts[archetype] = counts.get(archetype, 0) + 1
    block_counts = {kind: int(blocks[kind].sum()) for kind in BLOCK_KINDS}
    log("archetypes: " + ", ".join(f"{ARCHETYPE_NAMES[k]} {v}" for k, v in sorted(counts.items()))
        + f"; {capped} houses in villages brought down to {VILLAGE_LEVELS} storeys; {halls} halls of temples given a hall's height; {pitched} houses under a roof written down on the spot"
        + "; blocks from the map: " + ", ".join(f"{kind} {count}" for kind, count in block_counts.items()))
    return buildings


def _by_form(levels, metres, area, hull_share, historic, modern, ground):
    height = metres if metres is not None else (levels or 1) * 3.0
    levels = levels or max(1, round(height / 3.0))
    if levels <= 1:
        if area < 40:
            return SHED
        return JIANGNAN if historic else (INDUSTRIAL if area > 1200 else SHED)
    if levels <= 3:
        if area > 2500:
            return INDUSTRIAL
        if historic:
            return JIANGNAN
        return FARMHOUSE if area < 220 or ground > 25 else WALKUP
    if levels <= 7:
        if area > 4000:
            return INDUSTRIAL
        return JIANGNAN if historic and levels <= 2 else WALKUP
    # tall: dwellings are slim and come in clusters, offices are fat and glassy
    if area > 2600 or levels > 34 or (modern and area > 1200):
        return OFFICE
    if hull_share < 0.62:
        return OFFICE  # wings around a courtyard: a hotel, a hospital, an office compound
    return TOWER


def _guess_levels(archetype, area, tags):
    """Levels for a building with neither a measured height nor a level count."""
    default = {JIANGNAN: 2, WALKUP: 5, FARMHOUSE: 3, TOWER: 18, OFFICE: 10, INDUSTRIAL: 1, PUBLIC: 4, TEMPLE: 1, STATION: 2, SHED: 1}
    if archetype in default:
        return default[archetype]
    return 2 if area < 120 else 4 if area < 900 else 6


def _plausible(archetype, levels):
    """Keep level counts inside the range a building of that kind can have."""
    low, high = {JIANGNAN: (1, 3), WALKUP: (2, 8), FARMHOUSE: (1, 6), TOWER: (8, 45), OFFICE: (3, 80), INDUSTRIAL: (1, 6),
                 PUBLIC: (1, 25), TEMPLE: (1, 9), STATION: (1, 6), SHED: (1, 2)}[archetype]
    return int(min(high, max(low, levels)))


# Colours are names into the central palette (app/palette.json); the app turns them into ramp indices.
PLASTERS = ["plaster_white", "plaster_grey", "plaster_beige", "plaster_rose", "plaster_cream"]
VILLAGE_WALLS = ["concrete_grey", "tile_white", "brick_red", "plaster_white", "concrete_pale"]
TOWER_WALLS = ["plaster_white", "plaster_cream", "tile_white", "plaster_grey", "plaster_beige"]
OFFICE_WALLS = ["glass_blue", "glass_grey", "stone_pale", "glass_teal", "panel_white"]
INDUSTRIAL_WALLS = ["plaster_white", "concrete_grey", "metal_pale", "brick_red"]
PUBLIC_WALLS = ["stone_pale", "plaster_white", "plaster_cream", "glass_grey", "brick_red"]
JIANGNAN_WALLS = ["whitewash", "whitewash", "whitewash_aged", "plaster_grey"]
ROOFS_GREY = ["tile_grey", "tile_slate", "tile_dark"]
TANK_RED = ["tile_red", "tile_brown"]
# the low houses of the historic quarters, by the city's look ("houseStyle"): the white walls and dark
# tiles of Jiangnan; the plaster and near-black tiles of a shitamachi; the brick of a New York rowhouse
HOUSE_STYLES = {
    "jiangnan":   {"walls": JIANGNAN_WALLS, "roofs": ROOFS_GREY},
    "japan":      {"walls": ["plaster_grey", "plaster_cream", "plaster_beige", "concrete_grey", "wood_dark"], "roofs": ["tile_dark", "tile_dark", "tile_slate", "tile_grey"]},
    "brownstone": {"walls": ["brick_red", "brick_brown", "brown_brick", "plaster_cream", "concrete_grey"], "roofs": ["roof_flat_grey", "tile_grey"]},
}


def _materials(archetype, levels, area, historic, modern, seed, tags, house="jiangnan"):
    """-> (roof type, wall colour, roof colour, accent colours)."""
    pick = lambda options: options[seed % len(options)]
    if archetype == JIANGNAN:
        style = HOUSE_STYLES[house]
        if house == "brownstone":
            return ROOF_FLAT if seed % 3 else ROOF_GABLE, pick(style["walls"]), pick(style["roofs"]), {"trim": "concrete_grey", "door": "wood_dark"}
        return ROOF_HIP if seed % 3 == 0 else ROOF_GABLE, pick(style["walls"]), pick(style["roofs"]), {"trim": "wood_dark", "door": "wood_dark"}
    if archetype == FARMHOUSE:
        return (ROOF_GABLE if seed % 5 == 0 else ROOF_FLAT), pick(VILLAGE_WALLS), pick(ROOFS_GREY + ["concrete_grey"]), {"trim": "concrete_grey", "door": "wood_dark"}
    if archetype == WALKUP:
        return ROOF_FLAT, pick(PLASTERS), "roof_flat_grey", {"trim": "concrete_grey", "door": "wood_dark", "tank": TANK_RED[seed % 2]}
    if archetype == TOWER:
        return ROOF_FLAT, pick(TOWER_WALLS), "roof_flat_grey", {"trim": "plaster_cream", "glass": "window_dark"}
    if archetype == OFFICE:
        return ROOF_FLAT, pick(OFFICE_WALLS), "roof_flat_dark", {"trim": "metal_dark", "glass": "window_dark"}
    if archetype == INDUSTRIAL:
        roof = ROOF_SAW if seed % 4 == 0 else ROOF_GABLE if seed % 3 == 0 else ROOF_FLAT
        return roof, pick(INDUSTRIAL_WALLS), pick(["metal_blue", "metal_pale", "tile_red", "roof_flat_grey"]), {"trim": "concrete_grey"}
    if archetype == PUBLIC:
        return (ROOF_HIP if seed % 3 else ROOF_FLAT), pick(PUBLIC_WALLS), pick(ROOFS_GREY + ["roof_flat_grey"]), {"trim": "stone_pale", "glass": "window_dark"}
    if archetype == TEMPLE:
        return ROOF_GREAT, "temple_wall", "tile_dark", {"trim": "temple_red", "door": "temple_red"}
    if archetype == STATION:
        return ROOF_FLAT, "stone_pale", "roof_silver", {"trim": "metal_dark", "glass": "window_dark"}
    return ROOF_FLAT, pick(["concrete_grey", "metal_pale", "brick_red"]), pick(["roof_flat_grey", "tile_red", "metal_pale"]), {"trim": "concrete_grey"}
