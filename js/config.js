// Everything worth tuning is here.

export const BUILD = 41; // raise with every published version, so pasted results say what they measured
// The graphics settings. Each effect has levels: [name in the menu, what it sets in G.Qs]. at: its level in each preset. A new effect is a new row
// here: the menu, the presets and what is saved follow. Whatever a row sets can be read as G.Qs.name, or handed to a shader in shaderSettings() (gpu.js).
export const PRESETS = ['low', 'medium', 'high'];
export const EFFECTS = [
  // pixels: render cap, minScale: how far it may drop to stay smooth, sharpen: afterwards
  { key: 'res', name: 'Resolution', about: 'Costs the most', at: [0, 1, 2], levels: [['Low', { pixels: .75e6, minScale: .5, sharpen: .7 }], ['Medium', { pixels: 1.5e6, minScale: .55, sharpen: .4 }], ['High', { pixels: 3.2e6, minScale: .6, sharpen: .4 }]] },
  { key: 'mat', name: 'Materials', about: 'How sharp surfaces are', at: [0, 1, 2], levels: [['Low', { mat: 512, aniso: 2 }], ['Medium', { mat: 1024, aniso: 2 }], ['High', { mat: 1024, aniso: 4 }]] },      // mat: pixels across 2 m, aniso: seen at an angle
  { key: 'fine', name: 'Close-up detail', about: 'Scratches, fibres and grain', at: [1, 1, 2], levels: [['Off', { fine: 0 }], ['On', { fine: 512 }], ['Finer', { fine: 1024 }]] },                          // pixels across 38 cm
  { key: 'relief', name: 'Relief', about: 'Depth in seams and tread', at: [0, 1, 2], levels: [['Off', { relief: 0 }], ['On', { relief: 2 }], ['Finer', { relief: 3 }]] },                                     // steps into the surface
  { key: 'shine', name: 'Reflections', about: 'On floors and in mirrors', at: [1, 2, 3], levels: [['In mirrors', { shine: -1, refl: 12, mirror: .34, glass: .4 }], ['Puddles', { shine: 0, refl: 16, mirror: .34, glass: .4 }], ['Glossy floors', { shine: 1, refl: 20, mirror: .4, glass: .5 }], ['All floors', { shine: 2, refl: 28, mirror: .5, glass: .6 }]] },   // mirror, glass: scale of the reflected picture
  { key: 'light', name: 'Bounced light', about: 'How fast it follows a change', at: [0, 1, 2], levels: [['Slow', { units: 6, rays: 4 }], ['Medium', { units: 14, rays: 5 }], ['Fast', { units: 28, rays: 6 }]] },   // units: probe blocks per frame (2304 probes each), rays: per probe
  { key: 'corner', name: 'Dark corners', about: 'A matter of taste, costs nothing', at: [1, 1, 1], levels: [['Off', { corner: 0 }], ['Soft', { corner: 1 }], ['Strong', { corner: 1.7 }]] },   // corner: how much less light a corner gets, see open() in the probe shader
  { key: 'flash', name: 'Flashlight shadows', about: '', at: [0, 1, 2], levels: [['Coarse', { flash: 512, soft: 0 }], ['Sharp', { flash: 1024, soft: 0 }], ['Soft', { flash: 1024, soft: 1 }]] },
  { key: 'shade', name: 'Lamp shadows', about: 'Under and beside things', at: [0, 1, 2], levels: [['Blurred', { shade: 0, shadeTaps: 0 }], ['Clear', { shade: 512, shadeTaps: 4 }], ['Fine', { shade: 1024, shadeTaps: 4 }]] },   // shade: pixels across one lamp's picture
  { key: 'fog', name: 'Light in the air', about: 'Glow around lamps', at: [0, 1, 2], levels: [['Coarse', { fog: [40, 24, 24] }], ['Medium', { fog: [56, 32, 32] }], ['Fine', { fog: [80, 48, 40] }]] },
  { key: 'extra', name: 'Water and pieces', about: 'Aquariums, sparks, splinters', at: [0, 1, 2], levels: [['Few', { Q: 0 }], ['Medium', { Q: 1 }], ['Many', { Q: 2 }]] },
  { key: 'space', name: 'View of space', about: '', at: [0, 0, 1], levels: [['Normal', { pano: [2048, 1024], tiles: 20 }], ['Sharp', { pano: [3072, 1536], tiles: 40 }]] },                                    // tiles: drawn per frame while loading
];
export const EYE = 1.9, VIEWS = ['Final', 'Light', 'Normals', 'Colour', 'Voxels'];
export const SUN_DIR = [.42, .4, 1];

// Hits: at most this much, whatever happens. marks: how many stay, verts: triangles x 3 each may be cut into, bits: flying pieces,
// panes: how many panes of glass are kept ready, paneVerts: triangles x 3 each may break into,
// perFrame: impacts answered in one frame, share: how many of the pieces a surface asks for are made at each quality.
export const FX = { marks: 256, verts: 24, bits: 512, perFrame: 6, share: [.6, .8, 1], voices: 12, panes: 12, paneVerts: 900 };
