// The lit city has one look: the dark card and lit buildings of the approved
// opening study (2026-11-18), kept exactly as config.js defines them. It does
// not follow the site's light/dark theme. Only the scene background is set, so
// the canvas meets the dark stage that style.css draws around it.
export const CITY_STAGE = '#15191e';
export function applyCityStage(scene) {
  scene.CFG.COL.bg = [1, 3, 5].map(at => parseInt(CITY_STAGE.slice(at, at + 2), 16) / 255);
}
