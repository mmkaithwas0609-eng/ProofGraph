// The background: ProofGraph at work. Customer hubs sit in the field with their records around them;
// stray records drift in and snap onto the nearest hub (a merge), pulses run along the links, and now
// and then a doubtful link turns red and breaks (a false merge being split). Hubs link up faintly into
// a network. Pauses when the tab is hidden; a still frame when motion is reduced.
import { useEffect, useRef } from 'react';
import { motionAllowed } from './motion.js';

const RECORD_COLOURS = ['255,145,66', '174,123,255', '255,134,190', '20,241,199', '255,209,102'];
const HUB = '255,70,85';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default function GraphField() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return undefined;
    const moving = motionAllowed();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const mouse = { x: -9999, y: -9999 };
    let w = 0;
    let h = 0;
    let hubs = [];
    let strays = [];
    let flights = []; // a stray flying to its hub
    let flashes = []; // rings: green when a record joins, red when a link breaks
    let frame = 0;
    let last = performance.now();
    let nextMerge = 0;
    let nextSplit = 0;
    const glowSprite = document.createElement('canvas');
    glowSprite.width = glowSprite.height = 96;
    const gctx = glowSprite.getContext?.('2d');
    if (gctx) {
      const g = gctx.createRadialGradient(48, 48, 0, 48, 48, 48);
      g.addColorStop(0, `rgba(${HUB},0.55)`);
      g.addColorStop(1, `rgba(${HUB},0)`);
      gctx.fillStyle = g;
      gctx.fillRect(0, 0, 96, 96);
    }

    function makeRecord(x, y) {
      return { x, y, vx: rand(-0.12, 0.12), vy: rand(-0.12, 0.12), r: rand(1.6, 2.8), c: pick(RECORD_COLOURS) };
    }

    function build() {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(6, Math.min(22, Math.round((w * h) / 95000)));
      hubs = Array.from({ length: count }, () => {
        const hub = {
          x: rand(40, w - 40),
          y: rand(40, h - 40),
          vx: rand(-0.05, 0.05),
          vy: rand(-0.05, 0.05),
          phase: rand(0, 6.28),
          members: [],
        };
        const n = Math.round(rand(3, 7));
        for (let i = 0; i < n; i++) hub.members.push(member(hub));
        return hub;
      });
      strays = Array.from({ length: Math.round(count * 1.6) }, () => makeRecord(rand(0, w), rand(0, h)));
      flights = [];
      flashes = [];
    }

    function member(hub) {
      return {
        angle: rand(0, Math.PI * 2),
        dist: rand(26, 62),
        spin: rand(-0.0025, 0.0025),
        r: rand(1.8, 3),
        c: pick(RECORD_COLOURS),
        pulse: Math.random(),
        pulseSpeed: rand(0.003, 0.008),
        doubt: 0, // grows to 1 when the link is about to break (shown red)
        hub,
      };
    }

    const memberPos = (m) => ({ x: m.hub.x + Math.cos(m.angle) * m.dist, y: m.hub.y + Math.sin(m.angle) * m.dist });

    function mergeOne(now) {
      if (!strays.length || !hubs.length) return;
      const s = strays.splice(Math.floor(Math.random() * strays.length), 1)[0];
      let best = hubs[0];
      let bestD = Infinity;
      for (const hub of hubs) {
        const d = Math.hypot(hub.x - s.x, hub.y - s.y);
        if (d < bestD && hub.members.length < 10) {
          best = hub;
          bestD = d;
        }
      }
      const m = member(best);
      m.c = s.c;
      flights.push({ from: { x: s.x, y: s.y }, m, t: 0, start: now });
    }

    function splitOne() {
      const crowded = hubs.filter((hub) => hub.members.length > 3 && !hub.members.some((m) => m.doubt > 0));
      if (!crowded.length) return;
      const hub = pick(crowded);
      pick(hub.members).doubt = 0.001;
    }

    function step(dt, now) {
      for (const hub of hubs) {
        hub.x += hub.vx * dt;
        hub.y += hub.vy * dt;
        if (hub.x < 30 || hub.x > w - 30) hub.vx *= -1;
        if (hub.y < 30 || hub.y > h - 30) hub.vy *= -1;
        hub.phase += 0.0016 * dt;
        for (const m of hub.members) {
          m.angle += m.spin * dt;
          m.pulse = (m.pulse + m.pulseSpeed * dt) % 1;
        }
        // a doubtful link reddens, then breaks and its record drifts away again
        for (let i = hub.members.length - 1; i >= 0; i--) {
          const m = hub.members[i];
          if (m.doubt > 0) {
            m.doubt += 0.0006 * dt;
            if (m.doubt >= 1) {
              const p = memberPos(m);
              hub.members.splice(i, 1);
              const s = makeRecord(p.x, p.y);
              s.vx = ((p.x - hub.x) / (m.dist || 1)) * 0.5;
              s.vy = ((p.y - hub.y) / (m.dist || 1)) * 0.5;
              strays.push(s);
              flashes.push({ x: p.x, y: p.y, t: 0, c: '255,70,85' });
            }
          }
        }
      }
      for (const s of strays) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.999;
        s.vy *= 0.999;
        if (Math.abs(s.vx) < 0.04) s.vx += rand(-0.01, 0.01);
        if (Math.abs(s.vy) < 0.04) s.vy += rand(-0.01, 0.01);
        if (s.x < -10) s.x = w + 10;
        if (s.x > w + 10) s.x = -10;
        if (s.y < -10) s.y = h + 10;
        if (s.y > h + 10) s.y = -10;
      }
      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i];
        f.t = Math.min(1, (now - f.start) / 1400);
        if (f.t >= 1) {
          f.m.hub.members.push(f.m);
          const p = memberPos(f.m);
          flashes.push({ x: p.x, y: p.y, t: 0, c: '20,241,199' });
          flights.splice(i, 1);
        }
      }
      for (let i = flashes.length - 1; i >= 0; i--) {
        flashes[i].t += 0.0016 * dt;
        if (flashes[i].t >= 1) flashes.splice(i, 1);
      }
      if (now > nextMerge) {
        mergeOne(now);
        nextMerge = now + rand(900, 1800);
      }
      if (now > nextSplit) {
        splitOne();
        nextSplit = now + rand(5000, 9000);
      }
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);
      // the customer network: faint dashed links between nearby hubs, drawn as one path
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      for (let i = 0; i < hubs.length; i++) {
        for (let j = i + 1; j < hubs.length; j++) {
          const a = hubs[i];
          const b = hubs[j];
          if (Math.hypot(a.x - b.x, a.y - b.y) < 320) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const hub of hubs) {
        const near = Math.hypot(hub.x - mouse.x, hub.y - mouse.y) < 180;
        for (const m of hub.members) {
          const p = memberPos(m);
          const red = m.doubt > 0;
          const colour = red ? '255,70,85' : m.c;
          ctx.strokeStyle = `rgba(${colour},${red ? 0.25 + 0.5 * Math.abs(Math.sin(m.doubt * 20)) : near ? 0.42 : 0.24})`;
          ctx.lineWidth = red ? 1.6 : 1.1;
          if (red) ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(hub.x, hub.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.setLineDash([]);
          // a pulse running along the link
          if (!red) {
            const px = hub.x + (p.x - hub.x) * m.pulse;
            const py = hub.y + (p.y - hub.y) * m.pulse;
            ctx.fillStyle = `rgba(${m.c},0.9)`;
            ctx.beginPath();
            ctx.arc(px, py, 1.3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = `rgba(${colour},${near ? 1 : 0.85})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, m.r, 0, Math.PI * 2);
          ctx.fill();
        }
        // the hub: a glowing customer node, breathing gently
        const glow = (10 + Math.sin(hub.phase) * 3 + (near ? 6 : 0)) * 2.2;
        ctx.drawImage(glowSprite, hub.x - glow, hub.y - glow, glow * 2, glow * 2);
        ctx.fillStyle = `rgba(${HUB},1)`;
        ctx.beginPath();
        ctx.arc(hub.x, hub.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(hub.x, hub.y, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const s of strays) {
        ctx.fillStyle = `rgba(${s.c},0.55)`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      // records flying in to be merged, trailing a line
      for (const f of flights) {
        const to = memberPos(f.m);
        const e = 1 - Math.pow(1 - f.t, 3);
        const x = f.from.x + (to.x - f.from.x) * e;
        const y = f.from.y + (to.y - f.from.y) * e;
        const grad = ctx.createLinearGradient(f.from.x, f.from.y, x, y);
        grad.addColorStop(0, `rgba(${f.m.c},0)`);
        grad.addColorStop(1, `rgba(${f.m.c},0.8)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(f.from.x, f.from.y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = `rgba(${f.m.c},1)`;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const fl of flashes) {
        ctx.strokeStyle = `rgba(${fl.c},${0.9 * (1 - fl.t)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(fl.x, fl.y, 4 + fl.t * 26, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    function loop(now) {
      const dt = Math.min(48, now - last) / 16.67;
      last = now;
      step(dt, now);
      draw();
      if (!document.hidden) frame = requestAnimationFrame(loop);
    }

    const onMove = (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      if (!moving) draw();
    };
    const onVisible = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden && moving) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };
    let resizeTimer;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        build();
        if (!moving) draw();
      }, 150);
    };
    build();
    if (moving) frame = requestAnimationFrame(loop);
    else draw();
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return <canvas ref={ref} className="constellation graph-field" aria-hidden="true" />;
}
