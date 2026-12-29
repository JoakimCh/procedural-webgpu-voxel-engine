// Everything worth tuning is here.

export const BUILD = 10; // raise with every published version, so pasted results say what they measured
export const QUALITY = {
  //      pixels = render cap; mirror = floor reflection scale; units = probe blocks/frame (2304 probes each); rays = bounce rays/probe; tiles = far-view tiles/frame
  low:    { Q: 0, pixels: .75e6, minScale: .5, mat: 512,  aniso: 2, units: 6,  rays: 4, fog: [40, 24, 24], refl: 16, mirror: .34, flash: 512,  pano: [2048, 1024], tiles: 3 },
  medium: { Q: 1, pixels: 1.5e6, minScale: .55, mat: 512, aniso: 2, units: 14, rays: 5, fog: [56, 32, 32], refl: 20, mirror: .4,  flash: 1024, pano: [2048, 1024], tiles: 4 },
  high:   { Q: 2, pixels: 3.2e6, minScale: .6, mat: 1024, aniso: 4, units: 28, rays: 6, fog: [80, 48, 40], refl: 28, mirror: .5,  flash: 1024, pano: [3072, 1536], tiles: 8 },
};
export const EYE = 1.9, VIEWS = ['Final', 'Light', 'Normals', 'Colour', 'Voxels'];
export const HOME = [-17, 3, 2.4];          // start: room i, room j, yaw
export const SUN_DIR = [.42, .4, 1];
