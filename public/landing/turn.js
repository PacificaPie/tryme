// The opening timeline spends roughly half its time lifting the buildings.
// A drag gives most of the available travel to the physical turn instead.
const edge = .52, turn = .8;
const unit = n => Math.max(0, Math.min(1, n));
export const foldEnd = edge;
export const toTravel = phase => phase < edge ? phase * turn / edge
  : turn + (phase - edge) * (1 - turn) / (1 - edge);
export const toPhase = travel => travel < turn ? travel * edge / turn
  : edge + (travel - turn) * (1 - edge) / (1 - turn);

export function dragTravel(start, direction, dx, width) {
  const distance = Math.max(136, Math.min(340, width * .52));
  // For either resting face, start a turn in either direction. During a turn
  // preserve its orientation so dragging backwards unwinds it continuously.
  if (start === 0 || start === 1) {
    direction = (start === 0 ? -1 : 1) * (Math.sign(dx) || 1);
  }
  const travel = unit(start - direction * dx / distance);
  return {direction, travel, phase:toPhase(travel)};
}

export function settleFace({start, travel, speed}, target) {
  const delta = travel - start;
  if (Math.abs(delta) >= .09 && speed > .55) return delta > 0 ? 1 : 0;
  if (start === 0 || start === 1) return Math.abs(delta) >= .39 ? 1 - start : start;
  return Math.abs(delta) < .025 ? target : Number(travel >= turn / 2);
}
