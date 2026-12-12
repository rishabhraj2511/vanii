// Coordinates are expressed in palm lengths, with wrist travel kept separately.
// Sample both the shape and its path so similar poses can describe different signs.
const joints = [4, 8, 12, 16, 20, 5, 17];
export function handFrame(hands, aspect) {
  return hands.filter(hand => hand[0].y < .88).sort((a, b) => a[0].y - b[0].y)
    .map(hand => {
      const wrist = hand[0];
      const size = Math.max(.025, Math.hypot((hand[9].x - wrist.x) * aspect, hand[9].y - wrist.y),
        Math.hypot((hand[5].x - hand[17].x) * aspect, hand[5].y - hand[17].y));
      return [wrist.x * aspect, wrist.y, ...joints.flatMap(j => [
        (hand[j].x - wrist.x) * aspect / size, (hand[j].y - wrist.y) / size,
      ])].map(v => Math.round(v * 100) / 100);
    });
}
export function sample(frames) {
  return Array.from({ length: 7 }, (_, i) => frames[Math.round(i * (frames.length - 1) / 6)]);
}
function distance(frames, model, flip) {
  let cost = 0;
  for (let i = 0; i < frames.length; i++) {
    const a = frames[i], b = model[i];
    if (!a.length || !b.length) { cost += .7; continue; }
    const compare = (x, y) => {
      let shape = 0;
      for (let j = 2; j < x.length; j++) shape += Math.min(2, Math.abs(x[j] * (j % 2 ? 1 : flip) - y[j]));
      return shape / (x.length - 2);
    };
    cost += compare(a[0], b[0]) + .45 * Math.abs(a[0][1] - b[0][1]);
    if (a[1] && b[1]) cost += .22 * compare(a[1], b[1]);
    else if ((a[1] || b[1]) && (a[1] || b[1])[1] < .68) cost += .18;
    if (i && frames[0][0] && model[0][0]) {
      cost += .6 * Math.abs((a[0][0] - frames[0][0][0]) * flip - (b[0][0] - model[0][0][0]));
      cost += .6 * Math.abs(a[0][1] - frames[0][0][1] - (b[0][1] - model[0][0][1]));
    }
  }
  return cost / frames.length;
}
export function matchSign(frames, models, maxDistance = .44) {
  if (frames.length < 3 || frames.length > 40) return "";
  // A quick sign can occupy just three frames on a slower camera. Require
  // a closer match and compare all three poses in that case.
  const short = frames.length === 3;
  if (short) maxDistance = Math.min(maxDistance, .2);
  // Allow an extra lead-in or release frame around the isolated sign.
  const variants = short ? [sample(frames)] : [frames, frames.slice(1), frames.slice(0, -1)].map(sample);
  const scores = Object.entries(models).map(([word, examples]) => {
    let score = Infinity;
    for (const ref of examples) for (const sequence of variants)
      score = Math.min(score, distance(sequence, ref, 1), distance(sequence, ref, -1));
    return { word, score };
  }).sort((a, b) => a.score - b.score);
  const [first, second] = scores;
  return first && second && first.score < maxDistance && first.score < .84 * second.score ? first.word : "";
}

// Examples taught during a call come from the same signer and camera. Align
// their movement in time, allowing for a dropped frame or a change of pace.
function exampleDistance(frames, example) {
  const cost = (a, b) => {
    let shape = 0;
    for (let j = 2; j < a.length; j++) shape += Math.min(2, Math.abs(a[j] - b[j]));
    return shape / (a.length - 2) + .65 * Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  const pose = (a, b) => {
    if (a.length === 1 && b.length === 1) return cost(a[0], b[0]);
    // The tracker can swap the order of two hands at the same height.
    if (a.length === 1) return .16 + Math.min(cost(a[0], b[0]), cost(a[0], b[1]));
    if (b.length === 1) return .16 + Math.min(cost(a[0], b[0]), cost(a[1], b[0]));
    return .5 * Math.min(cost(a[0], b[0]) + cost(a[1], b[1]), cost(a[0], b[1]) + cost(a[1], b[0]));
  };
  const row = new Float32Array(example.length + 1).fill(Infinity);
  row[0] = 0;
  for (const frame of frames) {
    let diagonal = row[0];
    row[0] = Infinity;
    for (let i = 1; i <= example.length; i++) {
      const above = row[i];
      row[i] = pose(frame, example[i - 1]) + Math.min(diagonal, .04 + Math.min(above, row[i - 1]));
      diagonal = above;
    }
  }
  return row[example.length] / Math.max(frames.length, example.length);
}

export function matchExample(frames, examples) {
  if (frames.length < 4 || frames.length > 40) return "";
  let best = Infinity, next = Infinity, word = "";
  for (const [label, example] of examples) {
    if (frames.length < example.length / 2 || frames.length > example.length * 2) continue;
    const score = exampleDistance(frames, example);
    if (score < best) { next = best; best = score; word = label; }
    else if (score < next) next = score;
  }
  return best < .3 && best < .8 * next ? word : "";
}
