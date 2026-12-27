import type { CoffeeSymbol, PourShape } from "./symbols.ts";

type Color = [red: number, green: number, blue: number];
type Point = [x: number, y: number];

/**
 * Paints a cup of coffee, seen from above, and returns it as a data URL.
 *
 * Runs in Chromium, so it cannot use anything from outside its own body.
 *
 * Every pixel is worked out in four steps: how far it is from the milk, how
 * light the coffee is there, which bubbles cover it, and how the light falls on
 * it. Distances are in CSS pixels from the center of the cup, and y points down.
 */
export function paintCup({ pours, seed, thickness }: Omit<CoffeeSymbol, "description">) {
  const pixelsPerUnit = 2;
  const coffeeRadius = 194;
  const saucerRadius = 285;
  const imageReach = 330;
  // The coffee is worked out on a smaller square than the image.
  const coffeeReach = 210;
  const handle = { from: [118, 176] as Point, to: [156, 232] as Point, radius: 25 };
  // Points from the cup to the light, up and to the right.
  const light = { x: 0.42, y: -0.62, z: 0.66 };

  // ---------- Small math helpers ----------

  function clamp(value: number, low: number, high: number) {
    return Math.min(high, Math.max(low, value));
  }

  /** Goes from 0 to 1 between two values, with a soft start and a soft end. */
  function smoothstep(from: number, to: number, value: number) {
    const share = clamp((value - from) / (to - from), 0, 1);
    return share * share * (3 - 2 * share);
  }

  /** A soft bump: 1 at the center, fading to 0 on both sides. */
  function bump(value: number, center: number, width: number) {
    return Math.exp(-(((value - center) / width) ** 2));
  }

  /** Random numbers that are the same for the same seed (the mulberry32 algorithm). */
  function createRandom(start: number) {
    let state = start;

    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Smooth random hills: nearby points get nearby values between 0 and 1. */
  function createNoise(start: number) {
    const random = createRandom(start);
    const grid = Float32Array.from({ length: 256 * 256 }, random);
    const ease = (share: number) => share ** 3 * (share * (share * 6 - 15) + 10);

    return (x: number, y: number) => {
      const column = Math.floor(x);
      const row = Math.floor(y);
      const shareX = ease(x - column);
      const shareY = ease(y - row);
      const left = column & 255;
      const right = (column + 1) & 255;
      const top = (row & 255) << 8;
      const bottom = ((row + 1) & 255) << 8;
      const upper = grid[left | top] + (grid[right | top] - grid[left | top]) * shareX;
      const lower = grid[left | bottom] + (grid[right | bottom] - grid[left | bottom]) * shareX;

      return upper + (lower - upper) * shareY;
    };
  }

  const noise = createNoise(seed);

  /** Adds finer and finer noise on top of each other, for cloudy shapes. */
  function cloudyNoise(x: number, y: number, layers: number) {
    let total = 0;
    let weights = 0;
    let weight = 0.5;

    for (let layer = 0; layer < layers; layer += 1) {
      total += weight * noise(x, y);
      weights += weight;
      x = x * 2.03 + 17.1;
      y = y * 2.03 + 9.7;
      weight *= 0.5;
    }

    return total / weights;
  }

  // ---------- Step 1: how far every point is from the milk ----------

  /** The width of a pour from its start (0) to its end (1), as a share of its radius. */
  const widthAlongPour: Record<PourShape, (t: number) => number> = {
    bar: (t) => Math.sin(Math.PI * t) ** 0.28,
    bead: () => 1,
    drop: (t) =>
      t < 0.26
        ? 0.8 + 0.2 * Math.sin(((t / 0.26) * Math.PI) / 2)
        : 1 - ((t - 0.26) / 0.74) ** 1.7,
    even: () => 1,
    leaf: (t) => Math.sin(Math.PI * t) ** 0.62,
    lobe: (t) => 1 - t ** 1.5,
    ribbon: (t) => Math.sin(Math.PI * t) ** 0.4 * (1 - 0.3 * bump(t, 0.5, 0.07)),
    side: (t) => 0.5 + 0.5 * Math.sin(Math.PI * t) ** 0.7,
    tick: (t) =>
      t < 0.36
        ? 0.25 + 0.75 * Math.sin(((t / 0.36) * Math.PI) / 2) ** 0.8
        : 1 - ((t - 0.36) / 0.64) ** 1.9,
    tooth: (t) => 1 - 0.32 * t * t,
    torso: (t) => 1 - 0.25 * t,
  };

  /** Turns a pour into a row of overlapping circles. */
  function getCircles({ path, radius, shape }: CoffeeSymbol["pours"][number]) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", "path");
    element.setAttribute("d", path);
    const length = element.getTotalLength();
    const count = shape === "bead" ? 1 : Math.max(12, Math.ceil(length / 2.5));

    return Array.from({ length: count + 1 }, (_, index) => {
      const t = index / count;
      const { x, y } = element.getPointAtLength(length * t);
      const ahead = element.getPointAtLength(Math.min(length, length * t + 0.6));
      const behind = element.getPointAtLength(Math.max(0, length * t - 0.6));
      const distance = Math.hypot(ahead.x - behind.x, ahead.y - behind.y) || 1;

      return {
        x,
        y,
        radius: Math.max(0.2, radius * thickness * widthAlongPour[shape](t)),
        directionX: (ahead.x - behind.x) / distance,
        directionY: (ahead.y - behind.y) / distance,
        along: t * length,
      };
    });
  }

  // One value for every CSS pixel. Finer detail comes from blending neighbors.
  const mapSize = 2 * coffeeReach + 1;
  const createMap = () => new Float32Array(mapSize * mapSize);
  /** Distance to the edge of the nearest pour. Negative inside the milk. */
  const edgeDistance = createMap();
  /** The same, but pours that are close together melt into one outline. */
  const blendedDistance = createMap();
  /** Position across the nearest pour, for the streaks in the milk. */
  const acrossPour = createMap();
  /** Position along the nearest pour, for the streaks in the milk. */
  const alongPour = createMap();
  // Marks beads, which have no direction and so no streaks.
  const noStreaks = 999;

  function measurePours() {
    const strokes = pours.map(getCircles);

    for (let row = 0; row < mapSize; row += 1) {
      for (let column = 0; column < mapSize; column += 1) {
        const index = row * mapSize + column;
        const x = column - coffeeReach;
        const y = row - coffeeReach;

        if (x * x + y * y > 43000) {
          edgeDistance[index] = 200;
          blendedDistance[index] = 200;
          continue;
        }

        let nearest = Infinity;
        let closeness = 0;

        for (const [strokeIndex, circles] of strokes.entries()) {
          let distance = Infinity;
          let circle = circles[0];

          for (const candidate of circles) {
            const dx = x - candidate.x;
            const dy = y - candidate.y;
            const toEdge = Math.sqrt(dx * dx + dy * dy) - candidate.radius;

            if (toEdge < distance) {
              distance = toEdge;
              circle = candidate;
            }
          }

          closeness += Math.exp(-distance / 11);

          if (distance < nearest) {
            nearest = distance;
            const isBead = circles.length <= 2;
            const across = (x - circle.x) * -circle.directionY + (y - circle.y) * circle.directionX;
            acrossPour[index] = isBead
              ? noStreaks
              : across / Math.max(4, circle.radius) + strokeIndex * 7;
            alongPour[index] = circle.along;
          }
        }

        edgeDistance[index] = nearest;
        blendedDistance[index] = -11 * Math.log(closeness + 1e-30);
      }
    }
  }

  /** Reads a map between its points by blending the four around the position. */
  function readSmooth(map: Float32Array, x: number, y: number) {
    const mapX = clamp(x + coffeeReach, 0, mapSize - 1.01);
    const mapY = clamp(y + coffeeReach, 0, mapSize - 1.01);
    const column = Math.floor(mapX);
    const row = Math.floor(mapY);
    const shareX = mapX - column;
    const shareY = mapY - row;
    const index = row * mapSize + column;
    const upper = map[index] * (1 - shareX) + map[index + 1] * shareX;
    const lower = map[index + mapSize] * (1 - shareX) + map[index + mapSize + 1] * shareX;

    return upper * (1 - shareY) + lower * shareY;
  }

  /** Reads a map without blending across a seam, where one pour meets another. */
  function readWithSeams(map: Float32Array, x: number, y: number, largestStep: number) {
    const column = clamp(Math.trunc(x + coffeeReach), 0, mapSize - 2);
    const row = clamp(Math.trunc(y + coffeeReach), 0, mapSize - 2);
    const index = row * mapSize + column;
    const neighbors = [map[index], map[index + 1], map[index + mapSize], map[index + mapSize + 1]];

    if (Math.max(...neighbors) - Math.min(...neighbors) < largestStep) {
      return readSmooth(map, x, y);
    }

    const nearestColumn = clamp(Math.round(x + coffeeReach), 0, mapSize - 1);
    const nearestRow = clamp(Math.round(y + coffeeReach), 0, mapSize - 1);

    return map[nearestRow * mapSize + nearestColumn];
  }

  // ---------- Step 2: how light the coffee is, from 0 (espresso) to 1 (milk) ----------

  const coffeeSize = coffeeReach * 2 * pixelsPerUnit;
  const tone = new Float32Array(coffeeSize * coffeeSize);
  const milkHeight = new Float32Array(coffeeSize * coffeeSize);

  /** Soft bands of milk around the symbol, fading out toward the top of the cup. */
  function getRipple(x: number, y: number, radius: number, fromMilk: number) {
    const strengths = [0.46, 0.43, 0.37, 0.27, 0.16];
    const distance = Math.max(0, fromMilk);
    const wobble = 5 * (noise(x * 0.014 + 71, y * 0.014 + 13) - 0.5);
    const position = (distance + wobble - 4.6) / (9.4 + distance * 0.08);
    const band = Math.floor(position);

    if (position < 0 || band >= strengths.length) {
      return 0;
    }

    const share = position - band;
    const shape = smoothstep(0, 0.24, share) * (1 - smoothstep(0.3, 0.98, share));
    const lowerSide = smoothstep(
      -0.55,
      0.75,
      (y * 0.8 - Math.abs(x) * 0.12) / 120 + 0.9 * (noise(x * 0.009 + 5, y * 0.009 + 33) - 0.5) + 0.12,
    );
    const reach = band === 0 ? 0.45 + 0.55 * lowerSide : lowerSide;

    return shape * (1 - smoothstep(158, 180, radius)) * strengths[band] * reach;
  }

  /** Fine lines of coffee that were pulled along with the milk. */
  function getStreak(x: number, y: number, fromEdge: number, fromMilk: number) {
    const across = readWithSeams(acrossPour, x, y, 1.2);

    if (across > 900) {
      return 0;
    }

    const along = readWithSeams(alongPour, x, y, 12);
    const lines =
      noise(across * 3.1 + 20, along * 0.011 + across * 0.3) * 0.65 +
      noise(across * 7.3 + 4, along * 0.016) * 0.35;
    const outsideOverlaps = 1 - smoothstep(1.5, 5.5, fromEdge - fromMilk);
    const insideMilk = smoothstep(0.5, -3, fromEdge) * (1 - 0.5 * smoothstep(-10, -24, fromEdge));

    return outsideOverlaps * smoothstep(0.5, 0.8, lines) * 0.36 * insideMilk;
  }

  function pourMilk() {
    for (let row = 0; row < coffeeSize; row += 1) {
      for (let column = 0; column < coffeeSize; column += 1) {
        const x = (column + 0.5) / pixelsPerUnit - coffeeReach;
        const y = (row + 0.5) / pixelsPerUnit - coffeeReach;
        const radius = Math.hypot(x, y);

        if (radius > coffeeRadius + 2) {
          continue;
        }

        // Milk flows in slow, wide curves, so that is the only distortion.
        const driftX = (noise(x * 0.0125 + 3, y * 0.0125 + 8) - 0.5) * 13;
        const driftY = (noise(x * 0.0125 + 60, y * 0.0125 + 2) - 0.5) * 13;
        const flowX = x + driftX;
        const flowY = y + driftY;
        const fromEdge = readSmooth(edgeDistance, flowX, flowY);
        const fromMilk = readSmooth(blendedDistance, flowX, flowY);

        // Golden crema, darker near the wall and where the pour pushed it aside.
        const clouds = cloudyNoise(x * 0.011 + driftX * 0.05, y * 0.011 + driftY * 0.05, 3) - 0.5;
        let crema = 0.47 + clouds * 0.16;
        crema -= 0.1 * smoothstep(120, coffeeRadius, radius);
        crema += 0.035 * (noise(x * 0.9, y * 0.9) - 0.5);
        crema -= 0.09 * bump(fromMilk, 48, 20) * (1 - smoothstep(150, 178, radius));
        crema += getRipple(x, y, radius, fromMilk);
        // The thin toasted line around the milk.
        crema -= 0.2 * smoothstep(-1, 0.8, fromEdge) * Math.exp(-Math.max(0, fromEdge - 0.8) / 2.6);
        // Foam meets the wall in one thin, bright line.
        crema += 0.2 * smoothstep(coffeeRadius - 4.5, coffeeRadius - 1.5, radius);

        const softness = 0.7 + 2 * smoothstep(0.35, 0.8, noise(x * 0.02 + 44, y * 0.02 + 9));
        const milkShare = 1 - smoothstep(-softness, softness * 0.7, fromEdge);
        const milk =
          0.985 -
          getStreak(flowX, flowY, fromEdge, fromMilk) -
          0.09 * Math.exp(Math.min(0, fromEdge) / 2.4);

        const index = row * coffeeSize + column;
        tone[index] = crema + (milk - crema) * milkShare;
        milkHeight[index] = milkShare * 0.5;
      }
    }
  }

  // ---------- Step 3: tiny bubbles in the crema, never in the milk ----------

  function drawBubble(x: number, y: number, radius: number, strength: number) {
    const centerX = (x + coffeeReach) * pixelsPerUnit;
    const centerY = (y + coffeeReach) * pixelsPerUnit;
    const size = radius * pixelsPerUnit;
    const firstRow = Math.max(1, Math.trunc(centerY - size - 2));
    const firstColumn = Math.max(1, Math.trunc(centerX - size - 2));
    const endRow = Math.min(coffeeSize - 1, centerY + size + 2);
    const endColumn = Math.min(coffeeSize - 1, centerX + size + 2);

    for (let row = firstRow; row < endRow; row += 1) {
      for (let column = firstColumn; column < endColumn; column += 1) {
        const fromCenter = Math.hypot(column - centerX, row - centerY) / size;

        if (fromCenter > 1.3) {
          continue;
        }

        const index = row * coffeeSize + column;
        const hollow = -0.25 * (1 - smoothstep(0.45, 1, fromCenter));
        const rim = 0.07 * bump(fromCenter, 1.05, 0.18);
        tone[index] += strength * (hollow + rim);

        // Only the larger bubbles are big enough to catch the light.
        if (radius > 1) {
          const glintX = (column - centerX) / size - 0.3;
          const glintY = (row - centerY) / size + 0.35;
          tone[index] += strength * 0.4 * Math.exp(-(glintX ** 2 + glintY ** 2) / 0.035);
        }
      }
    }
  }

  function addBubbles() {
    const random = createRandom(seed + 5);
    const attempts = 15000;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const angle = random() * 6.2832;
      const radius = Math.sqrt(random()) * (coffeeRadius - 3);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      const fromMilk = readSmooth(blendedDistance, x, y);

      if (fromMilk < 20) {
        continue;
      }

      const nearWall = smoothstep(120, coffeeRadius, radius);
      const cluster = smoothstep(0.4, 0.7, cloudyNoise(x * 0.02 + 7, y * 0.02 + 90, 2) + 0.2 * nearWall);
      const chance = cluster * smoothstep(20, 48, fromMilk) * 0.8;

      if (random() < chance) {
        const largest = 1.5 + 1.5 * smoothstep(130, coffeeRadius, radius);
        drawBubble(x, y, 0.42 + random() ** 3.4 * largest, 0.45 + random() * 0.55);
      }
    }
  }

  // ---------- Step 4: color, light, and the cup itself ----------

  const coffeeColors: { tone: number; color: Color }[] = [
    { tone: 0, color: [74, 34, 10] },
    { tone: 0.18, color: [132, 70, 24] },
    { tone: 0.34, color: [176, 106, 44] },
    { tone: 0.48, color: [205, 142, 72] },
    { tone: 0.62, color: [223, 174, 110] },
    { tone: 0.76, color: [239, 209, 161] },
    { tone: 0.88, color: [248, 233, 208] },
    { tone: 1, color: [255, 251, 243] },
  ];

  function getCoffeeColor(value: number): Color {
    const limited = clamp(value, 0, 1);
    const next = Math.max(
      1,
      coffeeColors.findIndex((stop) => stop.tone >= limited),
    );
    const from = coffeeColors[next - 1];
    const to = coffeeColors[next];
    const share = (limited - from.tone) / (to.tone - from.tone);
    const mix = (channel: 0 | 1 | 2) =>
      from.color[channel] + (to.color[channel] - from.color[channel]) * share;

    return [mix(0), mix(1), mix(2)];
  }

  const imageSize = imageReach * 2 * pixelsPerUnit;
  const image = new ImageData(imageSize, imageSize);

  /** Lays a color over what is already at a pixel. */
  function cover(index: number, color: Color, opacity: number) {
    const { data } = image;
    const below = data[index + 3] / 255;
    const total = opacity + below * (1 - opacity);

    if (total <= 0) {
      return;
    }

    for (let channel = 0; channel < 3; channel += 1) {
      const limited = Math.min(255, color[channel]);
      data[index + channel] =
        (limited * opacity + data[index + channel] * below * (1 - opacity)) / total;
    }

    data[index + 3] = total * 255;
  }

  function tint(brightness: number, [red, green, blue]: Color): Color {
    return [brightness * red, brightness * green, brightness * blue];
  }

  /** The offset from a point to the nearest point on the line through the handle. */
  function getOffsetFromHandle(x: number, y: number): Point {
    const [fromX, fromY] = handle.from;
    const lineX = handle.to[0] - fromX;
    const lineY = handle.to[1] - fromY;
    const alongLine =
      ((x - fromX) * lineX + (y - fromY) * lineY) / (lineX * lineX + lineY * lineY);
    const share = clamp(alongLine, 0, 1);

    return [x - fromX - lineX * share, y - fromY - lineY * share];
  }

  /** How strongly a surface that faces this way is lit. */
  function getDiffuseLight(x: number, y: number, z: number) {
    return Math.max(0, x * light.x + y * light.y + z * light.z);
  }

  function paintShadowOnCard(index: number, x: number, y: number) {
    const wide = 0.4 * (1 - smoothstep(250, 318, Math.hypot(x + 15, y - 20)));
    const close = 0.22 * (1 - smoothstep(276, 294, Math.hypot(x + 5, y - 7)));
    cover(index, [0, 9, 20], Math.min(0.9, (wide + close) * 1.5));
  }

  /** The saucer: a raised lip, a slope, and a flat middle in the shadow of the cup. */
  function paintSaucer(index: number, x: number, y: number, radius: number, facing: number) {
    let brightness = 0.93;
    brightness += 0.055 * facing * smoothstep(236, 262, radius) * (1 - smoothstep(272, 280, radius));
    brightness -= 0.075 * facing * smoothstep(228, 238, radius) * (1 - smoothstep(238, 250, radius));
    brightness += 0.05 * smoothstep(274, 280, radius) * (0.4 + 0.6 * facing);
    brightness -= 0.13 * smoothstep(280, saucerRadius, radius) * (1 - facing * 0.6);
    brightness += (noise(x * 1.7, y * 1.7) - 0.5) * 0.006;

    const cupShadow =
      0.62 * (1 - smoothstep(204, 268, Math.hypot(x + 17, y - 23))) +
      0.25 * (1 - smoothstep(214, 228, Math.hypot(x + 3, y - 4)));
    const fromHandle = Math.hypot(...getOffsetFromHandle(x + 9, y - 12));
    const handleShadow =
      0.42 * (1 - smoothstep(handle.radius - 9, handle.radius + 13, fromHandle));
    const shadow = Math.max(cupShadow, handleShadow);
    // Shadows on white china turn blue, so red fades the most.
    const china: Color = [
      250 * (1 - shadow * 0.68),
      254 * (1 - shadow * 0.52),
      258 * (1 - shadow * 0.38),
    ];

    cover(index, tint(brightness, china), 1 - smoothstep(saucerRadius - 1, saucerRadius, radius));
  }

  function paintHandle(index: number, x: number, y: number) {
    const [offsetX, offsetY] = getOffsetFromHandle(x, y);
    const distance = Math.hypot(offsetX, offsetY);

    if (distance >= handle.radius + 1) {
      return;
    }

    const share = Math.min(1, distance / handle.radius);
    const normalX = offsetX / handle.radius;
    const normalY = offsetY / handle.radius;
    const normalZ = Math.sqrt(1 - share * share);
    const shine = Math.max(0, normalX * 0.25 - normalY * 0.38 + normalZ * 0.89) ** 46;
    const brightness = 0.66 + 0.36 * getDiffuseLight(normalX, normalY, normalZ) + shine * 0.16;

    cover(
      index,
      tint(brightness, [240, 247, 255]),
      1 - smoothstep(handle.radius - 0.7, handle.radius + 0.3, distance),
    );
  }

  function paintRim(index: number, outwardX: number, outwardY: number, radius: number) {
    const curve = clamp((radius - 209) / 10.5, -1, 1);
    const normalX = outwardX * curve;
    const normalY = outwardY * curve;
    const normalZ = Math.sqrt(1 - curve * curve * 0.92);
    const shine = Math.max(0, normalX * 0.24 - normalY * 0.36 + normalZ * 0.9) ** 60;
    const brightness = 0.62 + 0.44 * getDiffuseLight(normalX, normalY, normalZ) + shine * 0.12;

    cover(index, tint(brightness, [243, 249, 255]), 1 - smoothstep(218.6, 219.4, radius));
  }

  function paintInnerWall(index: number, radius: number, facing: number) {
    const nearCoffee = 1 - smoothstep(coffeeRadius - 1, coffeeRadius + 4, radius);
    const brightness = 0.74 - 0.2 * facing - 0.16 * nearCoffee;

    cover(index, tint(brightness, [226, 236, 246]), 1 - smoothstep(197.6, 199, radius));
  }

  function paintCoffee(index: number, x: number, y: number, radius: number, facing: number) {
    const column = Math.trunc((x + coffeeReach) * pixelsPerUnit);
    const row = Math.trunc((y + coffeeReach) * pixelsPerUnit);
    const coffeeIndex = row * coffeeSize + column;
    // The milk stands slightly above the coffee, so its edges catch the light.
    const slopeX = -(milkHeight[coffeeIndex + 2] - milkHeight[coffeeIndex - 2]) * 0.3;
    const slopeY =
      -(milkHeight[coffeeIndex + 2 * coffeeSize] - milkHeight[coffeeIndex - 2 * coffeeSize]) * 0.3;
    const toUnitLength = 1 / Math.hypot(slopeX, slopeY, 1);
    const diffuse = ((slopeX * light.x + slopeY * light.y + light.z) * toUnitLength) / light.z;
    const shine = Math.max(0, (slopeX * 0.3 - slopeY * 0.45 + 0.84) * toUnitLength) ** 70;
    const wallShadow =
      0.34 * smoothstep(166, 206, Math.hypot(x + 13, y - 18)) * smoothstep(-0.25, 0.9, facing);
    const brightness = (0.7 + 0.3 * diffuse) * (1 - wallShadow);
    const windowGlow = 0.1 * Math.exp(-(((x + 70) / 62) ** 2 + ((y - 96) / 30) ** 2));
    const glow = windowGlow + shine * 0.02;
    const [red, green, blue] = tint(brightness, getCoffeeColor(tone[coffeeIndex]));

    cover(
      index,
      [red + 255 * glow, green + 250 * glow, blue + 238 * glow],
      1 - smoothstep(coffeeRadius - 0.5, coffeeRadius + 0.7, radius),
    );
  }

  function paintImage() {
    for (let row = 0; row < imageSize; row += 1) {
      for (let column = 0; column < imageSize; column += 1) {
        const x = (column + 0.5) / pixelsPerUnit - imageReach;
        const y = (row + 0.5) / pixelsPerUnit - imageReach;
        const radius = Math.hypot(x, y);
        const index = (row * imageSize + column) * 4;
        const outwardX = x / radius;
        const outwardY = y / radius;
        // 1 on the side toward the light, and -1 on the side away from it.
        const facing = outwardX * 0.56 - outwardY * 0.83;

        // From the bottom layer to the top one.
        if (radius > saucerRadius - 2) {
          paintShadowOnCard(index, x, y);
        }

        if (radius < saucerRadius) {
          paintSaucer(index, x, y, radius, facing);
        }

        if (radius > 205) {
          paintHandle(index, x, y);
        }

        if (radius < 219.5) {
          paintRim(index, outwardX, outwardY, radius);
        }

        if (radius < 199) {
          paintInnerWall(index, radius, facing);
        }

        if (radius < coffeeRadius + 1) {
          paintCoffee(index, x, y, radius, facing);
        }
      }
    }
  }

  measurePours();
  pourMilk();
  addBubbles();
  paintImage();

  const canvas = document.createElement("canvas");
  canvas.width = imageSize;
  canvas.height = imageSize;
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Chromium has no 2D canvas to paint the cup on.");
  }

  context.putImageData(image, 0, 0);

  return canvas.toDataURL("image/webp", 0.93);
}
