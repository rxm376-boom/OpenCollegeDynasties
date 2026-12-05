import type { Play, Defense, RouteAssignment } from './playbook';
export type { RouteAssignment } from './playbook';

/**
 * The route the play gives a receiver: the routes run by his roster position, first read first,
 * so the sim's top receiver at a position runs the route the quarterback looks at first.
 */
export function routeAssignment(play: Play, index: number, position: string): RouteAssignment {
  const mine = play.targets.filter((t) => t.position === position),
    list = mine.length ? mine : play.targets;
  if (list.length) return list[index % list.length];
  return {
    name: play.call.toLowerCase(),
    lane: play.side === 0 ? 'inside' : 'outside',
    depth: play.depth,
    position,
    ...(play.family === 'screen' ? { screen: true } : {}),
  };
}
/** Simplified route/zone responsibility model. Coefficients are model assumptions, not film-derived estimates. */
export function coverageWindow(route: RouteAssignment, call: Defense, spot: number) {
  const deep = route.depth >= 16,
    short = route.depth <= 6,
    outside = route.lane === 'outside',
    seam = route.lane === 'seam';
  let open = 0,
    yac = 0,
    help = false,
    reason = 'The route meets the underneath coverage.';
  const w = call.window;
  switch (w.base) {
    case 'cover-2':
      open = deep
        ? seam
          ? 0.065
          : outside
            ? -0.045
            : 0.025
        : outside
          ? -0.055
          : short
            ? -0.025
            : 0.01;
      yac = outside ? -1 : 0.1;
      help = deep && !seam;
      reason =
        deep && seam
          ? 'The seam tests the space between the deep halves.'
          : outside && !deep
            ? 'The flat defender closes the outside window.'
            : 'Two deep safeties cap the outside route.';
      break;
    case 'quarters':
      open = deep ? (seam ? -0.07 : -0.075) : short ? 0.055 : outside ? 0.025 : -0.005;
      yac = short ? 1.8 : 0.1;
      help = deep;
      reason = deep
        ? 'Quarter defenders carry the vertical route.'
        : 'The throw attacks space beneath the four deep defenders.';
      break;
    case 'cover-3':
      open = deep ? (seam ? 0.04 : -0.065) : outside ? 0.025 : short ? -0.015 : 0.01;
      yac = short ? 0.4 : 0;
      help = deep && !seam;
      reason =
        seam && deep
          ? 'The seam stresses the boundary between deep thirds.'
          : 'Three deep defenders protect the vertical lanes.';
      break;
    case 'cover-1':
      open = route.crossing
        ? 0.05
        : deep
          ? outside
            ? 0.035
            : -0.045
          : !outside && !short
            ? -0.035
            : 0;
      yac = route.crossing ? 1 : 0.2;
      help = deep && !outside;
      reason = route.crossing
        ? 'Crossing traffic tests the man defender.'
        : help
          ? 'The middle safety helps over the top.'
          : 'The receiver faces single man coverage.';
      break;
    case 'two-man':
      open = deep ? -0.085 : route.crossing ? 0.015 : short ? -0.01 : -0.03;
      yac = -0.6;
      help = deep;
      reason = deep
        ? 'Two safeties help above the man coverage.'
        : 'The underneath defender trails the route with help deep.';
      break;
    case 'zero':
      open = deep ? 0.085 : route.crossing ? 0.055 : short ? 0.02 : 0.035;
      yac = 1;
      reason = 'Man coverage has no deep safety help; the rush must arrive.';
      break;
    case 'fire-zone':
      open = route.screen ? 0.07 : outside && !deep ? 0.045 : seam ? 0.035 : deep ? -0.025 : -0.015;
      yac = short ? 0.6 : 0;
      help = deep && !seam;
      reason = 'The route tests the zones vacated by pressure.';
      break;
    case 'contain':
      open = short && !outside ? -0.035 : deep ? -0.025 : 0.015;
      yac = -0.3;
      help = deep;
      reason = 'The underneath spy limits the interior outlet.';
      break;
    case 'prevent':
      open = deep ? -0.13 : short ? 0.1 : 0.045;
      yac = short ? 2 : -0.8;
      help = deep;
      reason = deep
        ? 'Deep defenders stay above the route.'
        : 'The defense concedes the underneath throw.';
      break;
    case 'goal-line':
      open = deep ? 0.1 : short && !outside ? -0.065 : outside ? 0.02 : -0.025;
      yac = -0.8;
      reason = 'Heavy goal-line personnel crowd the short middle.';
      break;
  }
  // what this call adds to its base coverage
  if (w.press && w.base !== 'quarters') {
    if (short) {
      open -= 0.03;
      reason = 'Press coverage jams the quick release.';
    } else if (deep && outside) open += 0.02;
  }
  if (w.press && w.base === 'quarters' && short && outside) {
    open -= 0.04;
    yac -= 0.5;
    reason = 'Press quarters squeezes the short outside throw.';
  }
  if (w.seamCarry && deep && seam) {
    open -= w.base === 'cover-2' ? 0.07 : 0.03;
    if (w.base === 'cover-2') reason = 'The middle linebacker runs with the seam.';
  }
  if (w.hookSafety && short && !outside) {
    open -= 0.03;
    reason = 'The rotated safety drops into the hook.';
  }
  if (w.droppedLineman && route.screen) {
    open -= 0.03;
    reason = 'The dropped lineman sits on the screen.';
  }
  if (w.cornerBlitz && outside && !deep) open += 0.02;
  if (route.screen && call.rush >= 5) {
    open += 0.035;
    yac += 1.3;
  }
  if (spot >= 85 && deep) {
    open -= 0.055;
    yac -= 1;
    reason += ' The end line compresses the throwing window.';
  }
  return { open, yac, help, reason };
}
