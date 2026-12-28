// Light through the day: golden mist, green day, violet dusk, moonlit night. Weather falls as in the office's own look.
export function makeLook(sdk) {
  const base = sdk.dayLook, p = base.presets;
  const night = {
    sky: ["#2b2a6b", "#1c3f63", "#0b2230"], fog: { color: 0x143a4c, density: 0.0085 }, ambient: { color: 0x46708c, intensity: 0.62 },
    hemi: { sky: 0x86a8f0, ground: 0x1d3a34, intensity: 0.42 }, dir: { color: 0xb4c8ff, intensity: 0.5, position: [-8, 18, 12], shadow: false },
  };
  const presets = Object.freeze({
    ...p,
    mist: { ...p.mist, sky: ["#4f7f8c", "#9fc2a6", "#ecd9a4"], fog: { ...p.mist.fog, color: 0xa9c9ae }, ambient: { color: 0x86a89a, intensity: 0.52 }, hemi: { sky: 0xcfe6c4, ground: 0x35503c, intensity: 0.4 }, dir: { color: 0xffe9b8, intensity: 0.52, position: [-12, 14, 10], shadow: false } },
    day: { ...p.day, sky: ["#3c8f9e", "#8accb4", "#dfe3a8"], fog: { color: 0x8cc4a8, density: 0.0072 }, ambient: { color: 0x9cc4b8, intensity: 0.36 }, hemi: { sky: 0xc6f0dc, ground: 0x4a6a44, intensity: 0.26 }, dir: { color: 0xfff0c4, intensity: 0.52, position: [-13, 17, 9], shadow: true } },
    dusk: { ...p.dusk, sky: ["#34286e", "#a0508e", "#f0a070"], fog: { color: 0x7c4f86, density: 0.0085 }, ambient: { color: 0x5a4a8c, intensity: 0.54 }, hemi: { sky: 0xb088dc, ground: 0x2c3640, intensity: 0.38 }, dir: { color: 0xffac7c, intensity: 0.75, position: [-15, 10, 13], shadow: true } },
    night: { ...p.night, ...night, farEvent: null }, rainNight: { ...p.rainNight, ...night }, snowNight: { ...p.snowNight, ...night },
  });
  return Object.freeze({ ...base, presets, modPalette: { ...sdk.MOD_PALETTE } });
}
