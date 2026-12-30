# Walking in the Rain

[Take the walk](https://krispya.github.io/walking-in-the-rain/) in a browser with WebGPU, on a computer or a phone. An iPhone needs iOS 26 or later.

A child walks down a path in the rain. At first there is only white paper, their footsteps, and the shape the rain makes as it breaks on them. As they go on, the world is drawn in around them in pencil, then the color runs out over it, and last of all the child is painted too. It is a real path in Livermore, California: down out of a park, along a creek, over a footbridge, up the road and through a church parking lot with big palm trees.

Leave the controls alone and the child walks by themselves. At the end the rain washes the picture away and it begins again.

The child can leave the path, go down to the edge of the creek and up to the fences. Left alone out there they stand for a while and then find their way back.

## Controls

On a computer, click to take control and start the sound. Move with WASD or the arrow keys, look with the mouse, and hold Shift to run. Press Escape to release the mouse. The number keys go to the stages of the picture, from 1 for white paper to 4 for the finished painting, and the ones after that to places along the walk.

On a phone, touch anywhere and drag to walk. Swipe with a second finger to look around. To run, push up to the runner above the stick and hold there until it turns gold. The sound starts with your first touch.

The walk starts without sound. The loudspeaker in the top right corner turns it on and off, and so does M. Turned off by hand, it stays off. It grows fainter when you leave it alone.

The screen stays on while the walk is open, once you have touched it. To play with no browser round the picture, add the page to your home screen: in Safari, Share and then Add to Home Screen.

Add `?stage=3` to the address to start further into the painting, `?at=585` to start so many metres along the walk, and `?stats` to see the frame rate.

## Running it

```sh
pnpm install
pnpm dev
```

Every push to `main` is tested, built and published to GitHub Pages.

The files in `public/assets` are made by the scripts in `scripts`. After `scripts/place/build.py`, `scripts/place/hills.py`, `scripts/hydrant.py`, `scripts/child.py` or `scripts/child-light.ts`, run `node scripts/pack.ts` to pack what they made for the app.

## How it loads

The walk starts before most of it is here. Each part is asked for when the one before it has come:

1. The child, the shape of the ground in rough and where the walk begins in full, about 0.6 MB with the code. The page asks for these before its script has arrived, and the child sets out on white paper.
2. The rest of the ground, the houses, the grass and the trees within 80 m of the start, about 1.4 MB. Then the first lines are drawn.
3. All the other trees and the hills, and last the color of the ground, about 2.2 MB.

The lines spread out from the child as they walk, and are held back to where all the trees have come, so none is seen to appear. The color waits for everything. Once it is all here, the light that comes up off the ground is worked out for every metre of it, from its color and the shadows that lie on it, for a fence to be green at the foot where it stands in grass. The sun does not move, so that is done once, in `src/frontends/webgpu/soil.ts`. What there is to work out goes a few milliseconds at a time, with frames in between. The code for this is in `src/stream` and `src/place/nearby.ts`.

A build marks the address of every file with what is in it, and the browser keeps the files under those addresses. Someone who comes back only downloads what has changed, however often a new version is published. If the signal drops, whatever was on its way is asked for again.

## Where it comes from

- **The map.** Streets, paths and buildings are from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). What is derived from it, in `public/assets/place`, is available under the same license.
- **The ground and the trees.** The trees stand where the [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program) lidar struck them. Along the street, those that were cut down since are put back from a USGS photograph from the air of June 1993. The color of the ground is from the USDA National Agriculture Imagery Program. All three are in the public domain. Along the creek they are set back to June of 1993 by the same photograph: those that had not come up are left out, those that were smaller are smaller, and the young trees and the brush that stood in between are put back, and so are the eucalyptus that were felled since. The wood of each tree is grown from its foot out to the leaves that the lidar struck. The grass is thick, thin or worn away in the same places as in a photograph of May 2016, with smaller patches made up between.
- **The hills.** They stand all the way round as they do in life, from the same two surveys, for 75 km. They are smoothed, and drawn three to eight times taller than they are, the lowest the most, or they would be lost behind the grass. Their tops are bare, for the sun dries them out, and a few oaks stand down the sides.
- **The plants.** Which kinds grow where was told with the help of sightings on [iNaturalist](https://www.inaturalist.org).
- **The child.** Modeled in Blender, with a head and hands from [MakeHuman](http://www.makehumancommunity.org) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)).
- **The sound.** Cut from [Freesound](https://freesound.org) recordings, all CC0, by jmbphilmes, nyoz, CAT-FOX_ALEX, NickTayloe, VKProduktion, audioninja001, Yuval, Whats_T, OBXJohn and launemax. `scripts/sound.py` lists each of them.
- **The upscaler.** [@pmndrs/upscaler](https://github.com/pmndrs/upscaler), under the MIT license in `vendor/upscaler`, with the changes listed there.

The look owes a lot to _rain_ (2013) and _Mixtape_ (2025).
