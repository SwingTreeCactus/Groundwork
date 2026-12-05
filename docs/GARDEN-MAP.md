# Garden as the map (2026-12-03/04; stage 1 built on Sandbox)

Mark's idea: make My garden explorable and tied to the real territory, since the Contacts map and My garden feel redundant. Explored on the design canvas "Groundwork garden map" (https://claude.ai/artifact/WB7BvL81KJzwZougiAqgqG). The current look is the artboard "Stone paths, soft fog" (Land3). Built in stages on the Sandbox branch only, each when Mark says: 1 look and feel (built), 2 growth (fog clearing, pencil to stone, home patch, archived spots), 3 details (zoom-in card, the appearing moment, offline streets, the Contacts map question).

## Directions tried
- Top-down garden map (areas as fenced plots, streets as stone paths): not more pleasing than today's garden.
- Street view (walk one street sideways) and a three-quarter block view with houses: led on to a real-map version.
- Google Earth-style tilt and rotate on the real map, no houses: underwhelming (thin, pale, tiny plants). Free rotation also disorients.
- **Township style (Mark's pick, "much better"):** fixed three-quarter angle that never rotates; real street layout, no houses; lots filled with trees, bushes, ponds; contacts are big chunky potted plants on stone pads. Area chips jump between areas; a home button returns.
- Floating islands per area: rejected (Mark, 2026-12-03).
- First one-land drawing: "too flat and a little small"; puffy cartoon mist "doesn't look natural"; small dense flagstones "too busy" (密集).

## Look (Mark, 2026-12-03/04: "now we're really getting somewhere")
- Camera close: an area fills the screen and you pan; neighbouring areas peek in at the edges.
- Depth: lawns a step above the paths on a grassy edge; a thick soil edge where land meets the fog; big trees with long shadows, hedges, grass tufts, mown stripes.
- Streets are stone paths: a few large, evenly laid flagstones per stretch in quiet shades of one warm stone, soft sand between, no outlines. If still too busy, the fallback is a plain sandy path with an occasional stone.
- Fog is soft and blurred, in layers (banks behind the land, banks in front of its edges, thin wisps across), never hard puff shapes.
- **Nothing may be confused with a contact (Mark, 2026-12-04).** A contact is always a terracotta pot with a face on a stone pad; nothing else in the garden ever has a pot, a face or a pad, and only contacts are tappable. Decoration that could read as a plant kind (young trees near spots, sunflower-like flowers, potted anything) is avoided where contacts stand.

## Agreed (Mark, 2026-12-03/04)
- **One connected land, not islands.** Areas are regions of the same ground, joined by the real streets, so over time you uncover the whole territory. Undiscovered land is under fog; the fog is the world's edge.
- The map grows as you go, never locked: no "N more to unlock", no percentages, nothing gated.
- ~~Drawing an area boundary clears the fog over it.~~ Replaced (Mark, 2026-12-04): **only contacts uncover land**; a drawn area with nobody in it stays in fog.
- The first contact there plants it; trees fill in as more arrive; worked streets turn from pencil to stone.
- First day: a small home patch with the garden objects (can, bunting, field guide, signpost) and one empty pot with a seed; tapping it opens New contact. A New area sign opens the area editor. Fog all around.
- A first contact with no drawn area grows at home until its area is drawn, then moves to it.
- Imports appear quietly, no moments.
- Tapping a plant glides in slowly (calm) and shows a status card: name, stage, street, growth bar ("2 more conversations to grow"; no thirst words), last visit, next visit, Discuss next time, Not home and Record a visit, Open. ‹ › hop to neighbours on the same street.
- **Cleared land never fogs over again.** Archiving, handing over or deleting a contact removes their plant, pot and pad; their spot becomes something low and flat set into the lawn (a small clover patch with a few tiny flowers flush with the grass, or a mossy stepping stone), with no height, pot, pad, name or tap. Restoring brings the plant back to the same spot. An area with no active contacts looks like a drawn-but-unplanted area. Only deleting the area itself returns its land to the fog.

## Open
- The first-day empty pot: the mockup gave it a face; under the rule above it may need to be faceless (or a bare pad) until the first contact is planted.
- How areas are told apart on one land (hedgerows on the boundary, a tint of ground, the sign).
- Land between areas: proposed that it clears as you work streets there.
- Where home sits on the real map (your location, or the middle of your areas).
- Whether the Contacts map view goes once the garden is the map.
- How a large real area fits the grid view; offline: cache the street data for your areas.

## Sandbox
Set up 2026-12-04: branch `Sandbox`, Cloudflare Worker `groundworksandbox` at https://groundworksandbox.swingtreecactus.workers.dev (see the handover). Never connect Drive there with the real Google account.

## Not a real map (Mark, 2026-12-04, after trying real streets on his phone)
The real-street version (stone paths from OpenFreeMap) worked but wasn't practical: plants far too small, no way to see everything, too much detail; the Interested map already covers the practical map. So the garden is a little world, not a map:
- **A lot per contact**, about a block in size, with the plant filling it; the gaps between lots are the stone paths. No real streets, parks or water.
- **Districts:** by the contact's Area; else by the drawn shape they stand in; else with whoever lives within about 800 m, named after their most common street ("Pershing Ave"); contacts with no area and no spot go to "Home". Works the same with no areas drawn (many people never draw any).
- Inside a district people keep their rough order (north rows first, west to east). Districts are packed tightly beside each other, keeping their real direction from the biggest where they can while the land takes the shape of the phone screen (Mark, 2026-12-04: "lots of wasted space"); one ring of lawn with trees goes around the whole land, not around each district; a short last row leaves lawn, not empty lots. Only contacts uncover land; everything else is fog.
- Full screen: no title bar on this screen (the menu button floats top right, the chips sit at the very top); zoom stops at 0.95 (Mark: plants got too big). In a browser tab the tab bar no longer adds a big bottom inset (Firefox on Android reported one; app-wide CSS, `display-mode: browser`).
- Round 3 (Mark, 2026-12-04: hard to move up and down until zoomed in; cramped and awkward, not inviting; a tap should zoom to a standard closeness with a status card sliding up; area tags in the way; too many things competing): the land moves every way at any zoom; wider paths, smaller plants (lg) on smaller pads, a shared lawn strip with trees between districts again; a tap glides to zoom 0.8 and slides up a card (name, stage · street, Open; the growth bar with "N more conversations to grow"; Last visit and Next visit; Discuss next time; Not home and Record a visit / Log study); the chips and buttons are gone except one districts button (pin) with the list, Whole garden and Classic garden; name stakes show only when zoomed in past 0.55; smaller signs.
- Round 4 (Mark, 2026-12-04: no sense of direction; doesn't like the floating island look): no soil cliffs; the ground goes on as wild meadow under a light haze, so undiscovered land reads as countryside, not sky. North is always straight up (real east right): positions are turned 45° into the grid (`gridOf`) and the land never turns to fit; districts keep their real directions first, the screen's shape second; a compass at the top left. Opens on the biggest district at an easy closeness (0.62); Whole garden in the districts list zooms out until the whole land fits; panning keeps the middle of the screen over the land.
- Round 5 (Mark, 2026-12-04: "lacks soul", sterile, squares on squares, a big gap from the mockup he liked; go back to the model games and apply what makes them immersive, live, no mockup). See "What makes the model games feel alive" below; built: organic districts, trails, swaying trees, cloud shadows, ripples, butterflies, visitors, props, the light of the hour, fireflies, the tap bounce, closer camera.
- Round 6 (Mark: a big step, still a little cramped): lots a third bigger (150 x 91) with the plants the same size, so more lawn between them; plants loosened less; fewer trees and bushes, kept further from plants and props.
- The status card is frosted glass (Mark asked for about 50% see-through; frosted is the standard way to keep it readable): 42% paper with a light 5 px blur and a soft halo behind the words (Mark: the heavier frost hid the garden); 60% paper where the browser can't blur.
- Only the pot and pad take taps, so tall leaves never steal a tap from the plant behind. A slightly steeper angle than 2:1 so a tall phone wastes less.
- Opens zoomed out on everything; pinch in; district chips frame one district; the home button frames all. Wooden district signs ride above the plants.

## Built on Sandbox (2026-12-04)
- js/land.js, shown in My garden on the sandbox only (`RV.config.sandbox`); "Classic garden" switches back (localStorage `rvapp.landOff`), and a Map button on the classic garden returns. Off the sandbox nothing changes.
- No map data: works offline. Fixed three-quarter view (grid east runs down-right, north up-right), drag to pan, pinch or wheel to zoom (down to the whole land, up to 1.8); the view is kept for the session. Tap a plant: a card with Open and Directions (the zoom-in card is stage 3).
- Tests: `node tests/land.test.js` (5), `python3 -I tests/land_ui.py [shots dir]` (18, including a run with no areas).
- Commits: b787334 (real-street version), ce254d8, f357267 (streets from vector tiles), then the little-world rewrite.

## What makes the model games feel alive (Township, Hay Day, Animal Crossing, Stardew), and what the garden takes from them
1. **Nothing is on a visible grid.** The games use grids underneath, but what you see is mounds of lawn, loose clusters and curving paths. Here: a district is a rounded lawn of overlapping mounds with a darker lip; plants are loosened off their lot (seeded per contact, so they stay put); no squares are drawn.
2. **Paths that lead somewhere.** Paths connect places you care about and invite the eye along. Here: a stepping-stone trail wanders past every plant in a district (nearest-neighbour tour, smoothed), and trails run across the meadow to the neighbouring districts.
3. **Constant gentle life.** Something always moves a little: leaves, water, clouds, critters. Here: trees and bushes sway on their own rhythm, cloud shadows drift across slowly, ponds ripple, a few butterflies flutter near plants, the garden's own visitors (rabbit, fox, bluebird…) stand near the plant they came for, fireflies come out at dusk and night. All of it stops with reduced motion.
4. **Props give each place a character.** Benches, lanterns, birdbaths, flower beds, picket fences, ponds, logs. Here: each district gets one or more (more for bigger ones), never on a plant's spot.
5. **The world goes on past the edge.** Countryside, not void. Here: wild meadow with tall grass, wildflowers and trees all around, under a light haze where you haven't reached.
6. **Light and time.** The hour shows: warm morning, bright day, orange dusk, blue night. Here: a light layer over the land by the hour (G.skyOf), fireflies at dusk and night.
7. **Feedback when you touch something.** Here: a tapped plant bounces (RV.plant.water), the camera glides to it, and its card slides up.
8. **Close enough to see faces.** Here: it opens on the biggest district at 0.78; the zoomed-out view is for orientation.
Still open from the games (later stages): sounds are out (calm rule); a home spot with the garden objects (watering can, bunting) on the land; the visitors walking along the trails; the seasons on the land.
