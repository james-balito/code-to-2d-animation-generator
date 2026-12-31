export function parseTimingSeconds(value, field, multiplier = 1) {
  let seconds;
  if (typeof value === "number" && Number.isFinite(value)) {
    seconds = value * multiplier;
  } else if (typeof value === "string") {
    const match = value.trim().match(/^(\d+(?:\.\d+)?|\.\d+)\s*(ms|s|sec|seconds)?$/i);
    if (!match) throw new SyntaxError(`${field} must be a number of seconds or use an ms/s suffix.`);
    seconds = Number(match[1]) * (match[2]?.toLowerCase() === "ms" ? 0.001 : multiplier);
  } else {
    throw new SyntaxError(`${field} must be a number of seconds.`);
  }

  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new SyntaxError(`${field} cannot be negative.`);
  }
  return seconds;
}

function readTimingField(shot, fields, label) {
  const field = fields.find((name) => shot[name] !== undefined);
  if (!field) return null;
  return parseTimingSeconds(shot[field], label, field.endsWith("Ms") ? 0.001 : 1);
}

export function getShotTiming(shot, text = "") {
  const duration = readTimingField(shot, ["duration", "dur", "durationMs", "durMs"], "Shot duration");
  const delay = readTimingField(shot, ["delay", "wait", "delayMs", "waitMs"], "Shot delay") ?? 0;
  if (duration !== null && duration <= 0) {
    throw new SyntaxError("Shot duration must be greater than zero.");
  }

  const words = String(text || shot.say || "").trim().split(/\s+/).filter(Boolean).length;
  return {
    duration: duration ?? Math.max(1.5, Math.min(8, words / 2.6)),
    delay,
    hasExplicitDuration: duration !== null,
    durationWeight: Math.max(1, words),
  };
}

export function buildSceneTimeline(scenes, audioDuration = 0, syncAudio = false) {
  const timings = scenes.map((scene) => getShotTiming(scene.shot || {}, scene.text));
  if (syncAudio && Number.isFinite(audioDuration) && audioDuration > 0) {
    const fixedDuration = timings.reduce(
      (total, timing) => total + timing.delay + (timing.hasExplicitDuration ? timing.duration : 0),
      0,
    );
    const flexibleWeight = timings.reduce(
      (total, timing) => total + (timing.hasExplicitDuration ? 0 : timing.durationWeight),
      0,
    );
    const availableDuration = audioDuration - fixedDuration;
    if (flexibleWeight > 0 && availableDuration > 0) {
      for (const timing of timings) {
        if (!timing.hasExplicitDuration) {
          timing.duration = availableDuration * timing.durationWeight / flexibleWeight;
        }
      }
    }
  }

  let cursor = 0;

  const timeline = timings.map(({ duration, delay }) => {
    cursor += delay;
    const start = cursor;
    cursor += duration;
    return { start, duration, end: cursor };
  });
  if (syncAudio && Number.isFinite(audioDuration) && audioDuration > cursor && timeline.length > 0) {
    timeline[timeline.length - 1].end = audioDuration;
  }
  return timeline;
}
