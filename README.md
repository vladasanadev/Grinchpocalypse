# GRINCH.exe: The Grinchpocalypse

A failed experiment in Santa's workshop has created an exponentially multiplying army of Grinches.
You are the last surviving elf. Grab the candy cane machine gun and save Christmas.

A 3D horde shooter that runs in the browser, with realistic winter-night graphics.

## Play

Open `index.html` in a modern desktop browser (Chrome, Edge, Firefox or Safari).
You can also serve the folder locally:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse | Aim |
| Hold left click | Shoot |
| Right click / Space | Throw an explosive present |
| Shift | Dash |
| P | Pause |
| M | Mute |

## Levels

1. **Silent Night**: a snowy brick town square at blue hour. Survive the first waves.
2. **Santa's Laboratory**: destroy the cloning machines while the clones keep coming.
3. **Grinchpocalypse**: a burning town, a huge army and a giant mutant Grinch boss.

Pickups drop from fallen Grinches: gingerbread (health), candy canes (ammo), presents (explosives) and gold stars (weapon upgrades).
Killing Grinches levels up the elf, and each level-up offers a choice of perks.

## Graphics

- Physically based materials with normal maps, roughness and snow that settles on upward faces.
- An HDR pipeline with ACES tone mapping, bloom, ambient occlusion, FXAA, depth of field on the title screen, film grain and vignette.
- Soft moonlight shadows, pooled point lights from lamps, windows, fires and explosions, wet reflective roads, fog and falling snow.
- Hundreds of animated Grinches drawn with GPU instancing; the walk cycle runs in the vertex shader.
- Every texture is generated in code when the game loads, so there are no image files.

Two quality presets: **HIGH** (default) and **FAST**. The game switches to FAST on its own if frames stay slow.
To force FAST, open `index.html#q=lite`.

## Tech

- [Three.js](https://threejs.org/) r128, loaded from cdnjs
- Plain JavaScript with no build step: `index.html` and `game.js`
- Music: an original arrangement on the public-domain *Carol of the Bells* melody, synthesized with the Web Audio API
