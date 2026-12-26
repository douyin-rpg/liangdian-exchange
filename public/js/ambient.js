/**
 * Ambient constellation background. The canvas is deliberately decorative:
 * it never captures pointer events, and reacts to the shared pointer position
 * with soft connecting lines while particles keep drifting on their own.
 */
export function initAmbient() {
  if (document.getElementById('lumen-starfield')) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'lumen-starfield';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const context = canvas.getContext('2d');
  if (!context) return;

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const pointer = { x: -9999, y: -9999, targetX: -9999, targetY: -9999, active: false, glow: 0 };
  let width = 0;
  let height = 0;
  let nodes = [];
  let raf = 0;

  function palette() {
    const theme = document.documentElement.dataset.theme;
    if (theme === 'ocean') return { node: '112,181,255', link: '83,154,255', accent: '255,167,80' };
    if (theme === 'emerald') return { node: '112,224,180', link: '75,175,140', accent: '255,179,91' };
    return { node: '255,173,111', link: '211,148,101', accent: '255,153,70' };
  }

  function seedNodes() {
    const count = Math.max(30, Math.min(96, Math.round((width * height) / 21500)));
    const random = () => Math.random();
    nodes = Array.from({ length: count }, () => ({
      x: random() * width,
      y: random() * height,
      vx: (random() - 0.5) * 0.19,
      vy: (random() - 0.5) * 0.19,
      radius: 0.8 + random() * 1.5,
      phase: random() * Math.PI * 2,
      depth: 0.55 + random() * 0.65,
    }));
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    seedNodes();
    paint(performance.now());
  }

  function onPointer(event) {
    pointer.targetX = event.clientX;
    pointer.targetY = event.clientY;
    if (!pointer.active) {
      pointer.x = pointer.targetX;
      pointer.y = pointer.targetY;
    }
    pointer.active = true;
  }

  function onLeave() {
    pointer.active = false;
  }

  function tick(now) {
    raf = 0;
    paint(now);
    if (!reduced) raf = requestAnimationFrame(tick);
  }

  function paint(now) {
    if (!width || !height) return;
    context.clearRect(0, 0, width, height);
    const colors = palette();

    if (pointer.active) {
      pointer.x += (pointer.targetX - pointer.x) * 0.12;
      pointer.y += (pointer.targetY - pointer.y) * 0.12;
      pointer.glow += (1 - pointer.glow) * 0.1;
    } else {
      pointer.glow *= 0.92;
    }

    if (!reduced) {
      for (const node of nodes) {
        node.x += node.vx * node.depth;
        node.y += node.vy * node.depth;
        if (node.x < -20) node.x = width + 20;
        if (node.x > width + 20) node.x = -20;
        if (node.y < -20) node.y = height + 20;
        if (node.y > height + 20) node.y = -20;
      }
    }

    // Soft light that makes the pointer feel connected to the sky.
    if (pointer.glow > 0.02) {
      const radius = 240;
      const halo = context.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, radius);
      halo.addColorStop(0, `rgba(${colors.accent},${0.10 * pointer.glow})`);
      halo.addColorStop(0.45, `rgba(${colors.accent},${0.045 * pointer.glow})`);
      halo.addColorStop(1, `rgba(${colors.accent},0)`);
      context.fillStyle = halo;
      context.fillRect(pointer.x - radius, pointer.y - radius, radius * 2, radius * 2);
    }

    const linkDistance = Math.min(190, Math.max(118, width / 9));
    context.lineWidth = 0.75;
    for (let i = 0; i < nodes.length; i += 1) {
      const first = nodes[i];
      for (let j = i + 1; j < nodes.length; j += 1) {
        const second = nodes[j];
        const dx = first.x - second.x;
        const dy = first.y - second.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= linkDistance) continue;
        const alpha = (1 - distance / linkDistance) * 0.20 * Math.min(first.depth, second.depth);
        context.strokeStyle = `rgba(${colors.link},${alpha.toFixed(3)})`;
        context.beginPath();
        context.moveTo(first.x, first.y);
        context.lineTo(second.x, second.y);
        context.stroke();
      }
    }

    // Links to the cursor, plus a warm highlight for nearby stars.
    if (pointer.glow > 0.025) {
      const nearDistance = Math.min(230, Math.max(155, width / 7));
      for (const node of nodes) {
        const dx = node.x - pointer.x;
        const dy = node.y - pointer.y;
        const distance = Math.hypot(dx, dy);
        if (distance < nearDistance) {
          const strength = 1 - distance / nearDistance;
          const gradient = context.createLinearGradient(node.x, node.y, pointer.x, pointer.y);
          gradient.addColorStop(0, `rgba(${colors.accent},${(0.10 + strength * 0.24) * pointer.glow})`);
          gradient.addColorStop(1, `rgba(${colors.accent},${0.025 * pointer.glow})`);
          context.strokeStyle = gradient;
          context.lineWidth = 0.75 + strength * 0.35;
          context.beginPath();
          context.moveTo(node.x, node.y);
          context.lineTo(pointer.x, pointer.y);
          context.stroke();
        }
      }
    }

    for (const node of nodes) {
      const twinkle = 0.55 + 0.45 * Math.sin(now * 0.0007 + node.phase);
      let distance = 9999;
      if (pointer.glow > 0.025) distance = Math.hypot(node.x - pointer.x, node.y - pointer.y);
      const lit = distance < 150 ? (1 - distance / 150) * pointer.glow : 0;
      const color = lit > 0.08 ? colors.accent : colors.node;
      const alpha = Math.min(0.9, 0.22 + twinkle * 0.42 + lit * 0.45);
      context.beginPath();
      context.arc(node.x, node.y, node.radius + lit * 1.4, 0, Math.PI * 2);
      context.fillStyle = `rgba(${color},${alpha.toFixed(3)})`;
      context.fill();
      if (lit > 0.08) {
        context.beginPath();
        context.arc(node.x, node.y, node.radius * 3.6, 0, Math.PI * 2);
        context.strokeStyle = `rgba(${colors.accent},${(0.22 * lit).toFixed(3)})`;
        context.lineWidth = 0.75;
        context.stroke();
      }
    }

    if (pointer.glow > 0.05) {
      context.beginPath();
      context.arc(pointer.x, pointer.y, 9, 0, Math.PI * 2);
      context.strokeStyle = `rgba(${colors.accent},${(0.5 * pointer.glow).toFixed(3)})`;
      context.lineWidth = 1.1;
      context.stroke();
      context.beginPath();
      context.arc(pointer.x, pointer.y, 2.3, 0, Math.PI * 2);
      context.fillStyle = `rgba(${colors.accent},${(0.92 * pointer.glow).toFixed(3)})`;
      context.fill();
    }
  }

  function schedule() {
    if (reduced) {
      paint(performance.now());
      return;
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }

  window.addEventListener('pointermove', (event) => {
    onPointer(event);
    if (reduced) schedule();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave, { passive: true });
  window.addEventListener('blur', onLeave);
  window.addEventListener('resize', () => {
    window.clearTimeout(resize._timer);
    resize._timer = window.setTimeout(resize, 120);
  });
  window.addEventListener('lumen:theme', () => paint(performance.now()));
  resize();
  schedule();
}
