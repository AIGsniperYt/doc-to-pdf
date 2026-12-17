const canvas = document.getElementById("networkCanvas");
const context = canvas?.getContext("2d", { alpha: true });
if (canvas && context) {
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let nodes = [];
  let pointer = null;
  let rgb = [76, 255, 154];
  let lastFrame = 0;
  let frameId = 0;
  const maxDistance = 188;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function readAccent() {
    const values = getComputedStyle(document.documentElement)
      .getPropertyValue("--emerald-rgb")
      .split(",")
      .map((value) => Number(value.trim()));
    if (values.length === 3 && values.every(Number.isFinite)) rgb = values;
  }

  function makeNodes(count) {
    return Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.22,
      vy: (Math.random() - 0.5) * 0.22,
      radius: 1.1 + Math.random() * 1.15,
      connections: 3 + Math.floor(Math.random() * 3)
    }));
  }

  function resize() {
    const oldWidth = width || window.innerWidth;
    const oldHeight = height || window.innerHeight;
    width = window.innerWidth;
    height = window.innerHeight;
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    if (nodes.length) {
      const sx = width / oldWidth;
      const sy = height / oldHeight;
      for (const node of nodes) {
        node.x *= sx;
        node.y *= sy;
      }
    }

    // Keep the network at a consistent visual density across screen sizes.
    // The cap prevents quadratic connection checks becoming expensive on 4K displays.
    const targetCount = Math.max(24, Math.min(220, Math.round((width * height) / 14000)));
    if (nodes.length < targetCount) {
      nodes.push(...makeNodes(targetCount - nodes.length));
    } else if (nodes.length > targetCount) {
      nodes.length = targetCount;
    }
    draw();
  }

  function update(delta) {
    const moveX = new Float32Array(nodes.length);
    const moveY = new Float32Array(nodes.length);

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distanceSquared = dx * dx + dy * dy;
        if (distanceSquared < 0.01 || distanceSquared > maxDistance * maxDistance) continue;
        const distance = Math.sqrt(distanceSquared);
        const strength = 0.018 * (1 - distance / maxDistance) / distance;
        const fx = dx * strength;
        const fy = dy * strength;
        moveX[i] -= fx;
        moveY[i] -= fy;
        moveX[j] += fx;
        moveY[j] += fy;
      }
    }

    const edgeBuffer = 68;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      let fx = moveX[i];
      let fy = moveY[i];

      if (node.x < edgeBuffer) fx += 0.012 * (1 - node.x / edgeBuffer);
      if (node.x > width - edgeBuffer) fx -= 0.012 * ((node.x - (width - edgeBuffer)) / edgeBuffer);
      if (node.y < edgeBuffer) fy += 0.012 * (1 - node.y / edgeBuffer);
      if (node.y > height - edgeBuffer) fy -= 0.012 * ((node.y - (height - edgeBuffer)) / edgeBuffer);

      if (pointer) {
        const dx = node.x - pointer.x;
        const dy = node.y - pointer.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 0.1 && distance < 105) {
          const force = 0.022 * (1 - distance / 105);
          fx += (dx / distance) * force;
          fy += (dy / distance) * force;
        }
      }

      node.vx += (fx + (Math.random() - 0.5) * 0.0011) * delta;
      node.vy += (fy + (Math.random() - 0.5) * 0.0011) * delta;
      const speed = Math.hypot(node.vx, node.vy);
      const maxSpeed = 0.32;
      if (speed > maxSpeed) {
        node.vx = node.vx / speed * maxSpeed;
        node.vy = node.vy / speed * maxSpeed;
      }
      node.x += node.vx * delta;
      node.y += node.vy * delta;

      if (node.x < 0) { node.x = 0; node.vx = Math.abs(node.vx); }
      if (node.x > width) { node.x = width; node.vx = -Math.abs(node.vx); }
      if (node.y < 0) { node.y = 0; node.vy = Math.abs(node.vy); }
      if (node.y > height) { node.y = height; node.vy = -Math.abs(node.vy); }
    }
  }

  function draw() {
    context.clearRect(0, 0, width, height);
    context.lineWidth = 0.75;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const nearby = [];
      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const b = nodes[j];
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance < maxDistance) nearby.push({ index: j, distance });
      }
      nearby.sort((x, y) => x.distance - y.distance);

      for (const link of nearby.slice(0, a.connections)) {
        if (link.index <= i) continue;
        const b = nodes[link.index];
        const alpha = 0.38 * (1 - link.distance / maxDistance);
        context.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
      }
    }

    for (const node of nodes) {
      context.beginPath();
      context.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      context.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.68)`;
      context.fill();
    }
  }

  function animate(time) {
    frameId = 0;
    if (document.hidden) return;
    if (time - lastFrame < 30) {
      frameId = requestAnimationFrame(animate);
      return;
    }
    const delta = Math.min((time - (lastFrame || time)) / 16.67, 2);
    lastFrame = time;
    if (!reducedMotion.matches) update(delta);
    draw();
    frameId = requestAnimationFrame(animate);
  }

  function start() {
    if (frameId) cancelAnimationFrame(frameId);
    lastFrame = 0;
    if (reducedMotion.matches) {
      draw();
      return;
    }
    frameId = requestAnimationFrame(animate);
  }

  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("pointermove", (event) => {
    pointer = { x: event.clientX, y: event.clientY };
  }, { passive: true });
  window.addEventListener("pointerleave", () => { pointer = null; }, { passive: true });
  document.addEventListener("visibilitychange", start);
  reducedMotion.addEventListener?.("change", start);
  new MutationObserver(readAccent).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  readAccent();
  resize();
  start();
}
