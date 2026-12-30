# References

What the walk was modeled from. Everything here is in the public domain, but for the photographs of the hills, which are under the licenses given with them. The pictures that belong to others, or that show where people live, are in `private`, which git leaves out: this repository is public.

## Photographs from the air

| Picture                                                                                                                                                          | From                                                                                                                                                                                                                                                                                                                       | Used for                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [1993, the whole walk](aerial/1993-06-12-usgs-whole-walk.jpg), [the street and the church](aerial/1993-06-12-usgs-street-and-church.jpg)                         | [USGS digital orthophoto](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-digital-orthophoto-quadrangle-doqs) of Livermore, southeast quarter, flown June 12, 1993. From [the archive of California](https://gisarchive.cnra.ca.gov/iso/ImageryBaseMapsLandCover/DOQQ/), file `o37121f7se`. | The trees that were cut down since, the young trees in the church lot, walks and drives, and which trees along the creek were there and how large |
| [2012](aerial/2012-05-20-naip-street-and-church.jpg), [2014](aerial/2014-06-06-naip-street-and-church.jpg), [2024](aerial/2024-05-15-naip-street-and-church.jpg) | USDA National Agriculture Imagery Program, by way of [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/dataset/naip)                                                                                                                                                                                  | What changed on the street, and when                                                                                                              |
| [The creek in 2012](aerial/2012-05-20-naip-creek.jpg), [in 2018](aerial/2018-07-25-naip-creek.jpg)                                                               | The same program                                                                                                                                                                                                                                                                                                           | The willows and the eucalyptus that are gone, and what each tree is                                                                               |
| [The creek in 2016](aerial/2016-05-29-naip-creek.jpg), [in infrared](aerial/2016-05-29-naip-creek-infrared.jpg)                                                  | The same program                                                                                                                                                                                                                                                                                                           | Where the grass is thick, and where the ground is bare                                                                                            |
| [The whole walk](aerial/naip-whole-walk.jpg), [in infrared](aerial/naip-whole-walk-infrared.jpg)                                                                 | The same program, by way of [the USGS](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer)                                                                                                                                                                                                      | The color of the ground, and what is alive on it                                                                                                  |

## The hills

Their shapes are from the elevation of the ground for 75 km round, by the [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program), and the oaks on them from the National Agriculture Imagery Program. `scripts/place/hills.py` fetches both. How they look is from these photographs, each made smaller:

| Picture                                                       | By                                                                                                                                                     | Used for                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| [From town, with snow](hills/snow-on-the-hills-from-town.jpg) | [Mrfoogles](https://commons.wikimedia.org/wiki/File:Snow_on_Livermore_hills.jpg), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)      | The treetops, then the soft hills, then the long blue ridge |
| [Rolling hills](hills/rolling-hills.jpg)                      | [Jay Huang](https://commons.wikimedia.org/wiki/File:Rolling_Hills_-_Flickr_-_Jaykhuang.jpg), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | How round they are, and how they overlap                    |
| [Mist between the hills](hills/mist-between-the-hills.jpg)    | [Ken Xu](https://commons.wikimedia.org/wiki/File:Green_hill_and_fog_-_Flickr_-_kenxu78.jpg), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | Where the mist lies                                         |
| [Oaks on Brushy Peak](hills/oaks-on-brushy-peak.jpg)          | [Mx. Granger](https://commons.wikimedia.org/wiki/File:Brushy_Peak.jpg), [CC0](https://creativecommons.org/publicdomain/zero/1.0/)                      | The oaks against the gold grass                             |

## Lidar

Drawn from the survey of Alameda County of 2021 by the [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program), which `scripts/place/survey.py` fetches.

- [The ground and the trees](lidar/ground-and-trees.jpg)
- [The roof of the church](lidar/church-roof.jpg)
- [The footbridge from the side](lidar/footbridge-from-the-side.jpg)
- [Trees from the side](lidar/trees-from-the-side.jpg), to tell their kinds by, and [those by the creek](lidar/creek-trees-from-the-side.jpg): the first is a fan palm and the second a eucalyptus

## Kept out of git

| Folder                       | What it is                                                                                                                                                                      | Whose                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `private/street`             | The nine views of the houses, of September 2007 and April 2011, and one of the tan house as it is now                                                                           | Google Street View                                                                                                                                         |
| `private/aerial-esri`        | The street, the church and the creek in 2010 and in recent years                                                                                                                | [Esri World Imagery Wayback](https://livingatlas.arcgis.com/wayback/)                                                                                      |
| `private/church`             | The church from a drone and from the ground                                                                                                                                     | [Cedar Grove Community Church](https://cedargrove.org/)                                                                                                    |
| `private/footbridge`         | The footbridge, the eucalyptus and the willows in 2005                                                                                                                          | [eLivermore](https://elivermore.com/photos/bike_lvr1.htm)                                                                                                  |
| `private/trail`              | The path by the creek in several years, up to 2023, for the grass beside it                                                                                                     | Walkers on [TrailLink](https://www.traillink.com/trail/arroyo-mocho-trail/), and the [Livermore Area Recreation and Park District](https://www.larpd.org/) |
| `private/creek`              | Arroyo Mocho gravel bars and green shallows, with studies of moss and trapped foam on other streams                                                                             | [Lonely Hiker](https://lonelyhiker.weebly.com/trails/arroyo-mocho-trail-in-livermore) and others credited in `private/creek/README.md`                     |
| `private/grass`              | The ground beside the path, named by how many meters along the walk each was taken: bare clay, straw, thin grass, tall oats and fallen leaves. `credits.txt` says who took each | Walkers on [iNaturalist](https://www.inaturalist.org/observations?iconic_taxa=Plantae&nelat=37.6755&nelng=-121.7655&swlat=37.6700&swlng=-121.7755)         |
| `private/mixtape`            | The look: screenshots of Mixtape (2025)                                                                                                                                         | Beethoven and Dinosaur, from [Steam](https://store.steampowered.com/app/2582320/)                                                                          |
| `private/jacket`             | The Lands' End Squall of the 1990s, front and back                                                                                                                              | Whoever sold it                                                                                                                                            |
| `private/maps`               | The route, drawn on a map, and the path behind the park                                                                                                                         | Google Maps                                                                                                                                                |
| `private/1993-usgs-original` | The photograph of 1993 as it was published. In the public domain, but 48 MB.                                                                                                    | USGS                                                                                                                                                       |

## How the grass grows

- **By the path** the ground is bare for a step or more, with straw and dead leaves on it, and the grass fills in over three or four meters. So it is in the photographs from the trail and in three pictures from the air, of March 2016, 2025 and 2026, when grass is green wherever it grows.
- **Further off** it comes in patches a few meters across: tall oats, short thin grass with earth between, and straw lying flat. `scripts/build.py` finds the large ones in the picture of May 2016, by how alive, how yellow and how bright the ground is, and the shaders make up the small ones.
- **Under the trees** there is little but leaves, and clumps at their feet.

## What stood along the creek, and when

- **The way in** from the park, and the narrower ways over the rise, are as walkers had worn them by 2010. They were traced from the photograph from the air of that year, and how the ground falls is from the lidar.
- **The wall** between the lawn and the gardens is of concrete block, 1.9 meters high by the lidar.
- **The white fences** of three rails at the north end of the footbridge are in the photographs of 2005.
- **The power line** at the end of the walk, with its poles, arms and wires, is from the lidar.
- **On the ground** in the dry months are twigs, bark, acorns and stalks, more of them under the trees, and few where people walk.

## How the trees by the creek were told apart

- **The path** runs on the track in every picture from 2010 to 2026, to within a meter or two.
- **Live oaks** are dark in March. **Valley oaks** are bare then, and round and dark in July.
- **The eucalyptus** on the north bank stood until after July of 2018 and was gone by May of 2021. One of them is left, by the footbridge.
- **The fan palm** beside the path is the Mexican kind, _Washingtonia robusta_. Its trunk is 35 centimeters thick in the lidar, half of what the Californian kind has, and its head is less than five meters wide. By its shadow it was 13.5 meters high in 2010, and it was 19 in 2021.
- **The willows** along the water and in the bend were green in May of 2012, and have been washed out or cleared.
- **Elms** by the footbridge, by a photograph of their leaves, and the shape and seasons of the rest.
- **Less sure:** which of the trees by the water are cottonwood, sycamore, walnut or willow.

## The trees along the street and by the church

- **None stands on asphalt or on a sidewalk** unless the photographs or the lidar have it there, and then it has an island with a curb, or a hole in the slab. `scripts/flora/grove.py` moves the others to the nearest ground, for the middle of a crown is not always over its trunk, and stops if one is left.
- **The islands** in the side street are three: a long one at its mouth, one like a drop with a lantern on it, and a round one where the street ends. The long one is in the pictures from the air of 1993, 2010 and 2016, and the one like a drop is in a photograph of April 2011, and stands 15 centimeters above the street in the lidar.
- **She-oaks** (_Casuarina_) look like pines and are not. In 2007 those on the corner went up in one pale trunk that fanned out into plumes, with the sky between them. The one on the corner leans a little to the south, has a heavy bough low on either side and a tuft of shoots on its trunk. The one on the island bends toward the street from halfway up.
- **The palms** are Canary Island date palms, _Phoenix canariensis_. How far out and how far down the head of each goes is from the lidar. Those by the corner have been cut back since 2007, so theirs are from the photographs of that year, one with its dead fronds still on. A frond is a solid feather, about 40 centimeters thick from wherever it is seen, with a blunt end.
- **Deodar cedars** by the church had tips that stood long and thin out of a broad crown in 2007. The lidar of 2021 has most of them flat on top. The two at the corner of the drive are as high as they are in the photograph, and the rest have tips like theirs. From the tip they go down in one even slope to their lowest boughs, in level tiers. The one by the street went out 4.5 m in 1993, 6.5 m in 2010 and 8 m in 2021, and is given 5.5 m.
- **A maple and two weeping birches** in the side street were just in leaf in April of 2011, with four pines behind them. They are as large as they were then, and not as in 1993.

### To add a tree from a photograph

Whatever is known of a single tree is written down in `scripts/flora/portraits.py`, and is built as it is there. The rest of that tree is grown, and so is every tree that is not there: she-oaks with trunks that bend about as much as the two that were measured, and the others a little.

1. If the photograph is new, add it to `PHOTOS` with which way it looks and the pixels of five or more things whose places are known, such as corners of roofs and trunks. Where it was taken from follows from those.
2. Add the tree to `PORTRAITS` by where it comes out of the ground, with whatever shows, in pixels: its `trunk` from the ground up and how thick it is, the `boughs` that stand out, `tufts` of shoots, how large its `crown` was, how far out in meters it could `reach` by photographs from the air, above what height it is `thin`, or where the `leader` of a cedar begins and ends.
3. Run `portraits.py` by itself. It says how far off the photograph is, which should be less than about 20 pixels, and what the traces come to in meters.
4. Run `scripts/build.py`, which stops if the tree did not grow as it was traced, and then `node scripts/pack.ts`. No other tree changes.

## To read

- On how Mixtape is made: [Creative Bloq](https://www.creativebloq.com/3d/video-game-design/the-opposite-of-ai-slop-how-mixtapes-handmade-animation-builds-real-emotion), [Unreal Engine](https://www.unrealengine.com/developer-interviews/mixtape-making-the-magic-of-nostalgia-come-alive-in-unreal-engine-5), [80 Level](https://80.lv/articles/interview-how-mixtape-synchronizes-gameplay-animation-music-with-ue5), [This Week in Videogames](https://thisweekinvideogames.com/feature/how-to-make-a-mixtape-beethoven-and-dinosaur-developer-interview/)
- What grows along the walk: [iNaturalist](https://www.inaturalist.org/observations?iconic_taxa=Plantae&nelat=37.6755&nelng=-121.7655&swlat=37.6700&swlng=-121.7755)
- How the two fan palms differ: [University of Florida](https://ask.ifas.ufl.edu/publication/ST669), [Horticultural Flora of South-eastern Australia](https://hortflora.rbg.vic.gov.au/taxon/adadd1c4-5340-11e7-b82b-005056b0018f)
- The church: [how its roof was redone](https://bertolinidirect.com/blog/case-study-cedar-grove-community-church)
