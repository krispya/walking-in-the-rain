"""Fetches the public surveys of the walk: lidar, aerial photographs, the street map and plant sightings.

Everything is in metres on a plane round ORIGIN, with x to the east and y to the north.

- Lidar: USGS 3D Elevation Program, Alameda County 2021. Public domain.
- Photographs: USDA National Agriculture Imagery Program, by way of the USGS and the Planetary Computer.
  Public domain.
- Map: OpenStreetMap contributors, under the Open Database License.
- Plants: sightings from iNaturalist, used only to tell which kinds grow where.
"""

import io
import json
import math
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import laspy
import numpy as np

CACHE = Path(__file__).resolve().parents[2] / "node_modules/.cache/place"
LIDAR = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_AlamedaCo_3_2021/"
PHOTOS = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?"
# May 29, 2016: what grass there was had gone to straw, and the bare ground shows best between it
DRY_PHOTO = "https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/{}/{}x{}.png?"
DRY_FLIGHT = "ca_m_3712118_se_10_.6_20160529_20161004"
MAP = "https://api.openstreetmap.org/api/0.6/map?bbox=-121.780,37.667,-121.761,37.678"
PLANTS = "https://api.inaturalist.org/v1/observations?"

ORIGIN = (37.6725, -121.7690)
RADIUS = 6378137.0
SCALE = math.cos(math.radians(ORIGIN[0]))
# West, east, south and north
AREA = (-560, 290, -230, 300)
PHOTO = (-600, 330, -260, 330)


def mercator(lat, lon):
    return math.radians(lon) * RADIUS, RADIUS * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


X0, Y0 = mercator(*ORIGIN)


def local(lat, lon):
    x, y = mercator(lat, lon)
    return (x - X0) * SCALE, (y - Y0) * SCALE


def lon_at(x):
    return math.degrees((X0 + x) / RADIUS)


def lat_at(y):
    return math.degrees(2 * math.atan(math.exp((Y0 + y) / RADIUS)) - math.pi / 2)


def get(url):
    request = Request(url, headers={"User-Agent": "place-survey/1.0"})
    for attempt in range(4):
        try:
            return urlopen(request, timeout=90).read()
        except OSError:
            if attempt == 3:
                raise


def cached(name, make):
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        path.write_bytes(make())
    return path


def lidar():
    """Columns of x, y, height above the sea, class, return number and number of returns."""
    path = CACHE / "points.npy"
    if path.exists():
        return np.load(path, mmap_mode="r")
    west, east, south, north = AREA
    box = (X0 + west / SCALE, Y0 + south / SCALE, X0 + east / SCALE, Y0 + north / SCALE)
    bounds = json.loads(get(LIDAR + "ept.json"))["bounds"]
    size = bounds[3] - bounds[0]

    def over(key):
        depth, x, y, _ = map(int, key.split("-"))
        s = size / 2**depth
        left, low = bounds[0] + x * s, bounds[1] + y * s
        return left < box[2] and left + s > box[0] and low < box[3] and low + s > box[1]

    todo, tiles = ["0-0-0-0"], []
    while todo:
        for key, count in json.loads(get(f"{LIDAR}ept-hierarchy/{todo.pop()}.json")).items():
            if over(key):
                (todo if count == -1 else tiles).append(key)

    def load(key):
        p = laspy.read(io.BytesIO(get(f"{LIDAR}ept-data/{key}.laz")))
        x, y = np.array(p.x), np.array(p.y)
        m = (x > box[0]) & (x < box[2]) & (y > box[1]) & (y < box[3])
        columns = ((x - X0) * SCALE, (y - Y0) * SCALE, np.array(p.z), p.classification, p.return_number, p.number_of_returns)
        return np.stack([np.asarray(c)[m] for c in columns], 1).astype(np.float32)

    with ThreadPoolExecutor(12) as pool:
        points = np.concatenate(list(pool.map(load, tiles)))
    CACHE.mkdir(parents=True, exist_ok=True)
    np.save(path, points)
    return points


def photo(name, bands):
    """An aerial photograph over PHOTO, half a metre to a pixel."""
    west, east, south, north = PHOTO
    query = dict(
        bbox=",".join(map(str, (X0 + west / SCALE, Y0 + south / SCALE, X0 + east / SCALE, Y0 + north / SCALE))),
        bboxSR=3857, imageSR=3857, size=f"{(east - west) * 2},{(north - south) * 2}", f="image",
        interpolation="RSP_CubicConvolution", bandIds=bands, format="png")
    return cached(f"{name}.png", lambda: get(PHOTOS + urlencode(query)))


def dry_photo(name, bands):
    """The same from a day at the end of spring, for the grass."""
    west, east, south, north = PHOTO
    corners = [f(v / SCALE) for v, f in ((west, lon_at), (south, lat_at), (east, lon_at), (north, lat_at))]
    url = DRY_PHOTO.format(",".join(map(str, corners)), (east - west) * 2, (north - south) * 2)
    query = dict(collection="naip", item=DRY_FLIGHT, assets="image", asset_bidx=f"image|{bands}")
    return cached(f"{name}.png", lambda: get(url + urlencode(query)))


def ways():
    """Every line and outline on the street map, as its tags and its points."""
    root = ET.parse(cached("map.osm", lambda: get(MAP))).getroot()
    nodes = {n.get("id"): local(float(n.get("lat")), float(n.get("lon"))) for n in root.iter("node")}
    out = []
    for way in root.iter("way"):
        tags = {t.get("k"): t.get("v") for t in way.iter("tag")}
        out.append((int(way.get("id")), tags, [nodes[n.get("ref")] for n in way.iter("nd") if n.get("ref") in nodes]))
    return out


def sightings():
    """Trees and shrubs somebody has stood by and named, as the genus and species and where."""
    query = dict(swlat=37.6700, swlng=-121.7755, nelat=37.6755, nelng=-121.7655, iconic_taxa="Plantae",
                 per_page=200, verifiable="true", geoprivacy="open", acc_below=25)
    found = json.loads(cached("plants.json", lambda: get(PLANTS + urlencode(query))).read_text())
    return [(o["taxon"]["name"], local(*map(float, o["location"].split(",")))) for o in found["results"] if o.get("taxon")]
