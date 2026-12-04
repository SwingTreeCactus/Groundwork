# Garden as the map (idea, 2026-12-03/04, not built)

Mark's idea: make My garden explorable and tied to the real territory, since the Contacts map and My garden feel redundant. Explored on the design canvas "Groundwork garden map" (https://claude.ai/artifact/WB7BvL81KJzwZougiAqgqG). The current look is the artboard "Stone paths, soft fog" (Land3). Nothing built; no code until Mark says build, and only via the sandbox (below).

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
- Drawing an area boundary clears the fog over it right away, bare: meadow, wildflowers, its sign, streets in pencil. Not barren-looking, never a to-do.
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

## Sandbox (recommended before any build; real users are on mygroundwork.app)
GitHub Pages serves `main` at mygroundwork.app. Plan: a `sandbox` branch deployed by Cloudflare Pages (production branch `sandbox`, no build, output `/`) to a *.pages.dev address; separate origin means separate on-device data. Cautions: never connect Drive in the sandbox with the real Google account (same Groundwork folder); Clean up and Drive sign-in won't work there until the workers' ALLOWED_ORIGIN and the Google client allow the sandbox origin. Code changes proposed (not yet approved): stats off on any host but mygroundwork.app, and a visible Sandbox label and different app name there. Pushing needs a session with write access to the repo.

## Stage 1, built on Sandbox (2026-12-04)
- js/land.js, shown in My garden on the sandbox only (`RV.config.sandbox`); "Classic garden" switches back (localStorage `rvapp.landOff`), and a Map button on the classic garden returns. Off the sandbox nothing changes.
- Land: each area shape (settings.areaShapes) is a raised lawn with a soil edge; contacts outside every shape get a round 75 m clearing. Everything else is fog (a blurred mask), with a few wisps.
- Streets, parks and water from OpenStreetMap through Overpass (`overpass-api.de`), fetched once for the land's box and kept on the phone for 30 days (localStorage `rvapp.landMap`); drawn as stone paths (an iso-laid flagstone pattern) with a grassy step, clipped to the land. Without a connection the land draws without streets.
- Plants: every live contact with a plant and a map point, at its spot, upright on a stone pad with its name stake (first name, last initial when shared). Tap: a card with Open and Directions (the zoom-in card is stage 3). Trees and bushes are seeded, away from streets, water and plants.
- Fixed three-quarter view (north up and to the right); drag to pan, pinch or wheel to zoom (0.35 to 2.6); opens on the area with the most plants; area chips glide to an area; the home button shows everything; the view is kept for the session.
- Privacy note for the main release: the land's bounding box goes to Overpass (OpenStreetMap), like addresses already go to Nominatim; the privacy page should say so.
- Tests: `node tests/land.test.js` (5), `python3 -I tests/land_ui.py [shots dir]` (16).
