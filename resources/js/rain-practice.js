export function createRainPractice(random = Math.random) {
  if (random() >= .5) return null;
  return { startsAt: .15 + random() * .75, elapsed: 0, started: false, interrupted: false };
}

export function isRaining(rain) {
  return Boolean(rain && rain.elapsed >= rain.startsAt);
}

export function advanceRainPractice(rain, dt, wiping) {
  if (!rain) return false;
  const wasRaining = isRaining(rain);
  rain.elapsed += dt;
  if (rain.elapsed < rain.startsAt) return false;
  rain.interrupted ||= rain.started && !wiping;
  rain.started ||= wiping;
  return !wasRaining;
}

export function rainPracticeResult(rain) {
  return isRaining(rain) ? rain.started && !rain.interrupted : null;
}
