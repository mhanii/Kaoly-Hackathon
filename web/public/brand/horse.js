// Classic script for the walkthrough; also imported by the React adapter.
// Horse.mount(canvas, {state}) -> {setState, pause, play, destroy}
// Horse.draw(canvas, state, elapsedMs) paints a single, seekable frame.
(function () {
  if (typeof window === "undefined") return;
  const colors = ["", "#bb400f", "#de470c", "#ff6719", "#fc762f", "#ffc361", "#fff1d2", "#160e0c"];
  const N = 56;
  const cycle = 500;
  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const ease = (x) => (1 - Math.cos(Math.PI * clamp(x))) / 2;

  // Four beats, then suspension with all four feet gathered under the barrel.
  // Timing study: Muybridge, Sallie Gardner (1878), plates 1–11.
  // vertical travel, poll drop, then [joint x/y, foot x/y] for each leg.
  // prettier-ignore
  const stride = [
    [ 0, 0, 12,36,  9,40, 16,36, 21,44, 32,38, 25,41, 34,38, 33,46],
    [-2,-1, 14,36, 21,40, 19,35, 28,41, 36,36, 28,38, 32,37, 26,40],
    [-3,-1, 17,35, 27,40, 22,34, 32,42, 40,33, 34,37, 36,34, 29,36],
    [-2, 0, 19,36, 27,46, 21,35, 32,42, 43,32, 41,38, 39,34, 34,37],
    [ 0, 1, 15,37, 20,46, 21,37, 30,45, 44,34, 50,39, 41,33, 38,39],
    [ 1, 2, 12,38, 13,46, 18,38, 23,46, 43,37, 49,45, 43,34, 50,39],
    [ 2, 2, 10,37,  5,45, 14,38, 16,46, 39,38, 42,46, 44,36, 53,42],
    [ 2, 1, 10,36,  3,40, 11,38,  9,46, 35,38, 35,46, 43,38, 49,46],
    [ 2, 0, 10,35,  3,39, 10,37,  4,44, 31,38, 28,46, 39,38, 42,46],
    [ 1,-1, 11,35,  5,38, 10,36,  3,41, 30,38, 21,44, 36,38, 36,46],
  ];
  const stand = [0, 0, 18, 37, 20, 46, 13, 37, 12, 46, 33, 38, 31, 46, 38, 38, 39, 46];
  const rear = [2, 0, 21, 38, 22, 46, 16, 37, 14, 46, 36, 25, 31, 32, 42, 22, 40, 30];
  const jump = [-6, -1, 11, 30, 5, 36, 10, 28, 3, 30, 40, 26, 35, 31, 45, 25, 51, 29];
  const tween = (a, b, t) => a.map((x, i) => mix(x, b[i], t));

  // Below 28 CSS pixels, switch to a separately cut portrait. Its eye,
  // ears and forehead stripe survive even at one device pixel per cell.
  const portrait = [
    "................",
    ".......2..4.....",
    ".......2244.....",
    "....55543333....",
    "...554333376....",
    ".....43333336...",
    "..554333333336..",
    ".54433333233334.",
    "...433332..3341.",
    ".5433332....44..",
    "..433332........",
    ".4333332........",
    ".33333332.......",
    ".333333332......",
    ".2222222222.....",
    "................",
  ];
  function small(state, ms) {
    const p = new Uint8Array(256);
    if (state === "thinking") {
      // Preserve single-cell legs and use a hand-hinted head, not a
      // browser downsample of the full horse (which loses the ears).
      const frame = ((ms % cycle) / cycle) * stride.length,
        i = Math.floor(frame);
      const pose = tween(stride[i], stride[(i + 1) % stride.length], frame - i);
      const dy = Math.round(pose[0] / 3);
      for (const k of [2, 10, 6, 14]) {
        const near = k === 6 || k === 14;
        const leg = [k < 10 ? 4 : 10, 8 + dy, ...pose.slice(k, k + 4).map((v) => Math.round(v / 3.5))];
        for (let j = 0; j < 4; j += 2) {
          const [x, y, X, Y] = leg.slice(j, j + 4);
          const count = Math.max(1, Math.abs(X - x), Math.abs(Y - y));
          for (let n = 0; n <= count; n++) {
            const offset = Math.round(mix(y, Y, n / count)) * 16 + Math.round(mix(x, X, n / count));
            p[offset] = near ? 3 : 1;
          }
        }
        if (near) p[leg[5] * 16 + leg[4]] = 5;
      }
      const body = [
        ".............4..",
        "............533.",
        "..........54373.",
        ".........5433334",
        "...443333333..34",
        "..3333333333....",
        "...33322233.....",
      ];
      body.forEach((row, y) => {
        for (let x = 0; x < 16; x++) if (row[x] !== ".") p[(2 + dy + y) * 16 + x] = Number(row[x]);
      });
      for (let x = 0; x < 4; x++)
        p[(6 + dy + Math.round(Math.sin((frame * Math.PI) / 5 + x * 0.5))) * 16 + x] = x < 2 ? 4 : 3;
      return p;
    }
    const dy = state === "approved" ? -Math.round(Math.sin(Math.min(ms / 720, 1) * Math.PI)) : 0;
    portrait.forEach((row, y) => {
      for (let x = 0; x < 16; x++) if (row[x] !== ".") p[(y + dy) * 16 + x] = Number(row[x]);
    });
    if (state === "listening") {
      p[10] = 5;
      p[30] = p[46] = 5;
      if (Math.sin(ms / 120) > 0) p[14] = 5;
    }
    if (state === "found") p[30] = p[45] = p[46] = p[47] = p[62] = 5;
    if (state === "blocked") p[173] = p[189] = p[205] = p[237] = 1;
    if (state === "approved") p[204] = p[221] = p[206] = p[191] = 5;
    return p;
  }

  // Paint on a tiny indexed grid. Integer cell edges stay sharp even when
  // the canvas width isn't divisible by the grid size.
  function art(state, ms) {
    const run = state === "thinking",
      listen = state === "listening";
    const rise = state === "blocked" ? ease((ms - 60) / 350) : 0;
    const leap = state === "approved" ? ease((ms - 80) / 300) - ease((ms - 380) / 340) : 0;
    const alert = state === "found" ? ease(ms / 190) : 0;
    const frame = ((ms % cycle) / cycle) * stride.length,
      i = Math.floor(frame);
    const pose = run
      ? tween(stride[i], stride[(i + 1) % stride.length], frame - i)
      : tween(tween(stand, rear, rise), jump, leap);
    const wave = Math.sin(run ? (frame * Math.PI) / 5 : ms / 480);
    const breath = run ? 0 : wave * 0.55;
    const hip = 17 + rise * 3,
      back = 26 + pose[0];
    const chest = 35 - rise * 4,
      shoulder = back - 12 * rise - 2 * leap + breath;
    const poll = 42 + 3 * Number(run) - 6 * rise + 2 * leap;
    const top =
      12 + pose[0] + pose[1] + 2 * leap + 3 * Number(run) - 6 * rise - 2 * alert - listen * 2 + breath;
    const pixels = new Uint8Array(N * N);
    function dot(c, x, y, w = 1, h = 1) {
      x = Math.round(x);
      y = Math.round(y);
      for (let r = Math.max(y, 0); r < Math.min(N, y + h); r++) {
        if (x < N && x + w > 0) pixels.fill(c, r * N + Math.max(0, x), r * N + Math.min(N, x + w));
      }
    }
    function line(c, x, y, X, Y, width, end = width) {
      const steps = Math.ceil(Math.hypot(X - x, Y - y) * 1.5) + 1;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          d = Math.round(mix(width, end, t));
        dot(c, mix(x, X, t) - (d - 1) / 2, mix(y, Y, t) - (d - 1) / 2, d, d);
      }
    }
    function oval(c, x, y, w, h) {
      for (let r = Math.ceil(y - h); r <= y + h; r++) {
        const half = w * Math.sqrt(Math.max(0, 1 - ((r - y) / h) ** 2));
        dot(c, x - half, r, Math.round(2 * half) + 1);
      }
    }
    // Carry the wave down the tail. Separate ribbons come back together
    // on impact, then part again as the hind feet leave the ground.
    const phase = (frame * Math.PI) / 5;
    for (let k = 0; k < 12; k++) {
      const t = k / 11,
        u = run ? 1 : Math.max(rise, leap);
      const x = run ? hip - 4 - k : hip - 4 - k * (0.64 + 0.26 * u) + Math.sin(5 * t + ms / 360) * t;
      const y = run
        ? back - 3 - 3 * t + Math.sin(phase - 4 * t) * (1 + t)
        : back - 3 + 15 * t * (1 - u) + Math.sin(5 * t - wave) * t * 2;
      if (run) dot(2, x - 2, y + 4 + t * (1 + 2 * Math.sin(phase - 5 * t)), 2, 2);
      dot(2, x - 1, y, 2, Math.round(6 - 4 * t));
      dot(k < 6 ? 4 : 5, x - 1, y - 1, 2, 2);
      if (k < 9) dot(3, x - 1, y + 1, 2, 2);
    }
    function leg(index, front, far) {
      const [kx, ky, x, y] = pose.slice(index, index + 4),
        c = far ? 1 : 3;
      const sx = front ? chest : hip,
        sy = front ? shoulder : back;
      const elbow = front ? sx - 1 : sx + 2,
        ey = sy + 5;
      line(c, sx, sy, elbow, ey, 7, front ? 4 : 6);
      line(c, elbow, ey, kx, ky, front ? 3 : 4, 2);
      line(c, kx, ky, x, y - 1, 2);
      dot(far ? 1 : 5, x - 1, y - 2, 2, 2);
      dot(far ? 2 : 4, x - 1, y, 3, 2);
    }
    leg(2, false, true);
    leg(10, true, true);
    line(2, hip, back + 1, chest, shoulder + 1, 10, 11);
    line(3, hip, back, chest, shoulder, 10, 10);
    oval(3, hip, back, 6, 6);
    oval(3, chest - 1, shoulder, 6, 7);
    oval(3, (hip + chest) / 2, (back + shoulder) / 2 + 1, 8, 5);
    line(2, hip + 2, back + 3, chest - 2, shoulder + 5, 3, 3);
    leg(6, false, false);
    leg(14, true, false);
    // A high arched crest, isolated ears, cheek, long taper and pale blaze.
    line(3, chest, shoulder, poll - 2, top + 1, 10, 6);
    line(4, chest - 4, shoulder - 5, poll - 4, top, 3, 4);
    for (let k = 0; k < 6; k++) {
      const x = mix(poll - 3, chest - 4, k / 6),
        y = mix(top - 2, shoulder - 5, k / 6);
      if (run) {
        const drift = Math.sin(phase - k * 0.8);
        const length = 7 + k + 2 * drift;
        line(k % 2 ? 4 : 5, x, y, x - length, y - 1 + drift, 2, 1);
      } else {
        line(k % 2 ? 4 : 5, x, y, x - 4 - k * 0.6 + wave, y + 1 + wave, 2, 1);
      }
    }
    line(4, hip - 3, back - 5, hip + 1, back - 5, 2, 1);
    line(4, hip - 4, back - 3, hip - 5, back, 1);
    line(2, chest - 3, shoulder + 3, chest - 1, shoulder + 6, 1, 2);
    line(4, chest + 2, shoulder - 1, poll - 1, top + 2, 2, 1);
    line(2, poll - 2, top, poll - 4, top - 5, 2, 1);
    line(4, poll, top, poll + (listen ? 2 : 1), top - 5, 3, 1);
    oval(3, poll, top + 1, 4, 4);
    const nose = poll + 6,
      low = top + 7 - rise * 2 + wave * 0.4;
    line(3, poll + 1, top, nose, low, 6, 4);
    line(6, poll + 3, top - 1, nose + 1, low - 2, 2, 1);
    dot(4, nose - 1, low - 1, 4, 3);
    dot(1, nose + 1, low - 1);
    dot(7, poll + 1, top, 2, !run && ms % 3700 > 3550 ? 1 : 2);
    if (listen) {
      for (let k = 0; k < 3; k++)
        dot(4 + (k % 2), 49 + 2 * k, 5 - k, 1, 2 + Math.round(1.5 + 1.5 * Math.sin(ms / 120 + k)));
    }
    if (alert) {
      const y = 7 + 3 * (1 - alert);
      dot(5, 52, y - 2, 1, 5);
      dot(5, 50, y, 5);
      dot(6, 52, y);
    }
    if (state === "approved" && ms > 240) {
      const x = 21,
        y = 7;
      line(5, x, y, x + 3, y + 3, 2);
      line(5, x + 3, y + 3, x + 9, y - 3, 2);
    }
    return pixels;
  }
  // Two speeds below the hoof line; the nearest stones pass in one stride.
  // Derive positions from elapsed time so scrubbing backwards is exact.
  function ground(ctx, ms, x0, y0, side) {
    const unit = side / N;
    for (let i = 0; i < 13; i++) {
      const near = i % 3 === 0;
      const travel = (ms / cycle) * (near ? 1.5 : 1);
      const x = 1 - ((i * 0.618 + travel) % 1);
      const size = Math.max(1, Math.round(unit * (near ? 1 : 0.6)));
      ctx.fillStyle = near ? "#fc762f" : i % 2 ? "#de470c" : "#ffc361";
      ctx.fillRect(
        x0 + Math.round(x * (side - size)),
        y0 + Math.round((near ? 52 : 49 + (i % 2)) * unit),
        size,
        size,
      );
    }
  }
  // Seekable, rather than a mutable particle simulation: the walkthrough
  // can jump directly to any point in the leap. Paint behind the horse.
  function burst(ctx, ms, x0, y0, side) {
    const unit = side / N;
    for (let i = 0; i < 32; i++) {
      const t = clamp((ms - 150 - (i % 5) * 16) / 560);
      if (!t || t === 1) continue;
      const angle = i * 2.4;
      const radius = 5 + (1 - (1 - t) ** 3) * (14 + ((i * 7) % 10));
      const x = 28 + radius * Math.cos(angle);
      const y = 24 + radius * Math.sin(angle) * 0.85 + 10 * t * t;
      const size = Math.round(unit * (i % 3 ? 1.1 : 1.8) * (1 - t * t));
      ctx.fillStyle = colors[2 + (i % 4)];
      ctx.fillRect(x0 + Math.round(x * unit), y0 + Math.round(y * unit), size, size);
    }
  }
  function skid(ctx, ms, x0, y0, side) {
    const unit = side / N;
    for (let i = 0; i < 24; i++) {
      // Front hooves dig in first, back hooves catch the weight later.
      const front = i % 2 === 0;
      const t = clamp((ms - (front ? 70 : 235) - (i % 4) * 16) / 475);
      if (!t || t === 1) continue;
      const reach = 5 + ((i * 7) % 12);
      const distance = reach * (2 * t - t * t);
      const x = front ? 37 + distance : 18 - distance;
      const y = 47 - (4 + (i % 9)) * 4 * t * (1 - t) + 3 * t;
      const size = Math.round(unit * (i % 3 ? 1.25 : 2) * (1 - t));
      ctx.fillStyle = colors[2 + (i % 4)];
      ctx.fillRect(x0 + Math.round(x * unit), y0 + Math.round(y * unit), size, size);
    }
  }

  // All horses share one 30-frame atlas. Bake depth into four palettes
  // once, so no per-runner filters, geometry or timers are needed.
  const poses = 30;
  const layers = [
    // size, ground level, brightness, stride duration (ms)
    [0.26, 0.25, 0.48, 640],
    [0.34, 0.43, 0.66, 565],
    [0.41, 0.65, 0.82, 520],
    [0.52, 0.94, 1, 470],
  ];
  let atlas;
  function makeAtlas() {
    const strip = document.createElement("canvas");
    strip.width = poses * N;
    strip.height = layers.length * N;
    const ctx = strip.getContext("2d");
    const image = ctx.createImageData(strip.width, strip.height);
    // Pack the palettes once in the host byte order; no per-pixel arrays.
    const data = new Uint32Array(image.data.buffer);
    const rows = layers.map(([, , light]) => {
      const rgba = new Uint8ClampedArray(colors.length * 4);
      for (let i = 1; i < colors.length; i++) {
        const rgb = parseInt(colors[i].slice(1), 16);
        rgba[i * 4] = (rgb >> 16) * light;
        rgba[i * 4 + 1] = ((rgb >> 8) & 255) * light;
        rgba[i * 4 + 2] = (rgb & 255) * light;
        rgba[i * 4 + 3] = 255;
      }
      return new Uint32Array(rgba.buffer);
    });
    for (let frame = 0; frame < poses; frame++) {
      const cells = art("thinking", (frame * cycle) / poses);
      for (let i = 0; i < cells.length; i++) {
        if (!cells[i]) continue;
        const x = frame * N + (i % N);
        const y = Math.floor(i / N);
        for (let row = 0; row < rows.length; row++) {
          data[(row * N + y) * strip.width + x] = rows[row][cells[i]];
        }
      }
    }
    ctx.putImageData(image, 0, 0);
    return strip;
  }
  function stampede(ctx, w, h, ms) {
    atlas ??= makeAtlas();
    ctx.imageSmoothingEnabled = false;
    for (let row = 0; row < layers.length; row++) {
      const [scale, baseline, , duration] = layers[row];
      const size = Math.min(h * scale, w * 0.4);
      const count = Math.max(3, Math.min(40, Math.ceil(w / (size * 1.32))));
      const spacing = w / count;
      const strideTime = ms / duration;
      const distance = strideTime * size * 1.1;
      for (let i = 0; i < count; i++) {
        const seed = (i * 0.618 + row * 0.37) % 1;
        const length = Math.round(size * (0.9 + 0.15 * seed));
        const x = Math.round((distance + spacing * (i + 0.25 * seed + row * 0.48)) % w) - length;
        const y = Math.round(h * baseline - length * (0.81 + 0.08 * seed));
        const frame = Math.floor(((strideTime + seed) % 1) * poses);
        ctx.drawImage(atlas, frame * N, row * N, N, N, x, y, length, length);
        // Wrap the same runner continuously, without popping in at the edge.
        if (x < 0) ctx.drawImage(atlas, frame * N, row * N, N, N, x + w, y, length, length);
      }
    }
  }
  function draw(canvas, state = "idle", ms = 0) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssWidth = canvas.clientWidth,
      cssHeight = canvas.clientHeight;
    const w = Math.round(cssWidth * dpr),
      h = Math.round(cssHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      // An unstyled standalone canvas takes its dimensions from its bitmap.
      // Don't let high-DPI resizing double its layout size on every frame.
      if (dpr > 1 && canvas.clientWidth === w && w !== cssWidth) canvas.style.width = cssWidth + "px";
      if (dpr > 1 && canvas.clientHeight === h && h !== cssHeight)
        canvas.style.height = cssHeight + "px";
    }
    ctx.clearRect(0, 0, w, h);
    if (state === "stampede") return stampede(ctx, w, h, Math.max(0, ms));
    const compact = Math.min(cssWidth, cssHeight) < 28;
    const p = (compact ? small : art)(state, Math.max(0, ms));
    const size = compact ? 16 : N;
    // Neighbours share a single integer boundary. A transparent gutter
    // otherwise reads as a cut through the flank on dark backgrounds.
    const side = Math.min(w, h);
    const x0 = Math.floor((w - side) / 2),
      y0 = Math.floor((h - side) / 2);
    const edges = new Int32Array(size + 1);
    for (let i = 0; i <= size; i++) edges[i] = Math.round((i * side) / size);
    const rim = Math.round((side / size) * 0.3);
    if (state === "thinking" && side >= 56) ground(ctx, ms, x0, y0, side);
    if (state === "approved" && side >= 56) burst(ctx, ms, x0, y0, side);
    if (state === "blocked" && side >= 56) skid(ctx, ms, x0, y0, side);
    for (let i = 0; i < p.length; i++) {
      if (!p[i]) continue;
      const col = i % size,
        row = Math.floor(i / size);
      const x = x0 + edges[col],
        y = y0 + edges[row];
      const width = Math.max(1, edges[col + 1] - edges[col]);
      const height = Math.max(1, edges[row + 1] - edges[row]);
      ctx.fillStyle = colors[p[i]];
      ctx.fillRect(x, y, width, height);
      if (side >= 6 * size) {
        ctx.fillStyle = "rgba(76,20,0,.16)";
        ctx.fillRect(x, y + height - 1, width, 1);
        ctx.fillRect(x + width - 1, y, 1, height - 1);
      }
      // Rim light on exposed edges only, so the silhouette stays legible
      // even as the orange mesh behind the hero crosses the coat colour.
      if (rim && !compact) {
        ctx.fillStyle = p[i] < 3 ? "#fc762f" : "#ffcf79";
        if (!p[i - size]) ctx.fillRect(x, y, width, rim);
        if (!col || !p[i - 1]) ctx.fillRect(x, y, rim, height);
        ctx.fillStyle = "#952b0b";
        if (!p[i + size]) ctx.fillRect(x, y + height - rim, width, rim);
        if (col === size - 1 || !p[i + 1]) ctx.fillRect(x + width - rim, y, rim, height);
      }
    }
  }
  function mount(canvas, { state = "idle", paused = false } = {}) {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false,
      elapsed = 0,
      last = null,
      id = 0;
    function tick(now) {
      if (last !== null) elapsed += Math.max(0, now - last);
      last = now;
      draw(canvas, state, media.matches ? (state === "thinking" ? cycle * 0.7 : 420) : elapsed);
      if (
        !paused &&
        !media.matches &&
        visible &&
        !document.hidden &&
        !((state === "blocked" || state === "found" || state === "approved") && elapsed >= 800)
      )
        id = requestAnimationFrame(tick);
    }
    function refresh() {
      cancelAnimationFrame(id);
      last = null;
      if (visible && !document.hidden) tick(performance.now());
    }
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    const resize = new ResizeObserver(() => {
      // Prepare a single still at layout time, before the herd scrolls into
      // view. Only the intersection observer starts continuous playback.
      if (!visible && !document.hidden && state === "stampede") draw(canvas, state, elapsed);
      else refresh();
    });
    intersection.observe(canvas);
    resize.observe(canvas);
    media.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    return {
      setState(next) {
        state = next;
        elapsed = 0;
        refresh();
      },
      pause() {
        paused = true;
        refresh();
      },
      play() {
        paused = false;
        refresh();
      },
      destroy() {
        visible = false;
        cancelAnimationFrame(id);
        intersection.disconnect();
        resize.disconnect();
        media.removeEventListener("change", refresh);
        document.removeEventListener("visibilitychange", refresh);
      },
    };
  }
  window.Horse = { mount, draw };
})();
