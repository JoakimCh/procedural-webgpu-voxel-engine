// Everything worth tuning is here.

export const BUILD = 35; // raise with every published version, so pasted results say what they measured
export const QUALITY = {
  //      mat = pixels across 2 m of material; fine = across 38 cm of what you only see close up, 0 = none
  //      pixels = render cap; mirror = floor reflection scale; glass = the same for a mirror on a wall; units = probe blocks/frame (2304 probes each); rays = bounce rays/probe; tiles = tiles of the map of space drawn per frame while loading
  low:    { Q: 0, pixels: .75e6, minScale: .5, mat: 512,  fine: 0,    aniso: 2, units: 6,  rays: 4, fog: [40, 24, 24], refl: 16, mirror: .34, glass: .4, flash: 512,  pano: [2048, 1024], tiles: 18 },
  medium: { Q: 1, pixels: 1.5e6, minScale: .55, mat: 1024, fine: 512,  aniso: 2, units: 14, rays: 5, fog: [56, 32, 32], refl: 20, mirror: .4, glass: .5,  flash: 1024, pano: [2048, 1024], tiles: 24 },
  high:   { Q: 2, pixels: 3.2e6, minScale: .6, mat: 1024, fine: 1024, aniso: 4, units: 28, rays: 6, fog: [80, 48, 40], refl: 28, mirror: .5, glass: .6,  flash: 1024, pano: [3072, 1536], tiles: 40 },
};
export const EYE = 1.9, VIEWS = ['Final', 'Light', 'Normals', 'Colour', 'Voxels'];
export const SUN_DIR = [.42, .4, 1];

// Hits: at most this much, whatever happens. marks: how many stay, verts: triangles x 3 each may be cut into, bits: flying pieces,
// panes: how many panes of glass are kept ready, paneVerts: triangles x 3 each may break into,
// perFrame: impacts answered in one frame, share: how many of the pieces a surface asks for are made at each quality.
export const FX = { marks: 256, verts: 24, bits: 512, perFrame: 6, share: [.6, .8, 1], voices: 12, panes: 12, paneVerts: 900 };
