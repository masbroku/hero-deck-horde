import { WORLD } from "./data.js?v=20261230c";

export function render(ctx, game, realTime) {
  ctx.clearRect(0, 0, WORLD.w, WORLD.h);

  // background
  const bg = ctx.createLinearGradient(0, 0, 0, WORLD.h);
  bg.addColorStop(0, "#101522");
  bg.addColorStop(0.55, "#151d2e");
  bg.addColorStop(1, "#1d2436");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);

  // subtle path / battlefield rings
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  ctx.lineWidth = 3;
  for (let y = 120; y < WORLD.h; y += 160) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WORLD.w, y);
    ctx.stroke();
  }

  // hero formation glow
  ctx.fillStyle = "rgba(110,168,255,0.05)";
  ctx.beginPath();
  ctx.roundRect(130, 1020, 640, 460, 80);
  ctx.fill();

  drawMoveBands(ctx, game, realTime);
  drawCrystals(ctx, game, realTime);
  drawHeroes(ctx, game, realTime);
  drawEnemies(ctx, game);
  drawFx(ctx, game, realTime);
  drawVignette(ctx);
}

function drawCrystals(ctx, game, t) {
  for (const c of game.crystals) {
    const isCat = c.type === "catalyst";
    const pulse = 1 + Math.sin(t * 5 + c.wobble) * (isCat ? 0.12 : 0.07);
    const fade = Math.min(1, (c.life - c.age) / 1.5);
    ctx.save();
    ctx.globalAlpha = Math.max(0, fade);
    ctx.translate(c.x, c.y);
    ctx.scale(pulse, pulse);
    if (isCat) {
      // big distinct catalyst crystal
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = 28;
      ctx.fillStyle = "#ffd166";
      diamond(ctx, 0, 0, 34);
      ctx.fillStyle = "#fff3c4";
      diamond(ctx, 0, 0, 16);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#ffb703";
      ctx.lineWidth = 3;
      diamondStroke(ctx, 0, 0, 44);
      ctx.font = "bold 22px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff8e1";
      ctx.fillText("TAP!", 0, 68);
    } else {
      const val = c.value;
      ctx.shadowColor = val >= 3 ? "#7be495" : "#6ee7f9";
      ctx.shadowBlur = 16;
      ctx.fillStyle = val >= 3 ? "#7be495" : "#69e2ff";
      diamond(ctx, 0, 0, val >= 3 ? 20 : 14);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.65)";
      diamond(ctx, -3, -3, val >= 3 ? 8 : 5);
    }
    ctx.restore();
  }
}

function diamond(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
}

function diamondStroke(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.stroke();
}

function drawMoveBands(ctx, game, t) {
  const canMove = game.canReposition();
  const alpha = canMove ? 0.65 + Math.sin(t * 4) * 0.15 : 0.32;
  const fb = game.getBand("front");
  const bb = game.getBand("back");
  const fl = game.getFrontLineY();
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.setLineDash([10, 10]);
  ctx.lineWidth = canMove ? 3 : 2;

  // Front band
  ctx.fillStyle = "rgba(110,168,255,0.06)";
  ctx.fillRect(110, fb.minY, 680, fb.maxY - fb.minY);
  ctx.strokeStyle = "rgba(110,168,255,0.85)";
  ctx.beginPath();
  ctx.roundRect(110, fb.minY, 680, fb.maxY - fb.minY, 26);
  ctx.stroke();

  // Back band
  ctx.fillStyle = "rgba(123,228,149,0.05)";
  ctx.fillRect(110, bb.minY, 680, bb.maxY - bb.minY);
  ctx.strokeStyle = "rgba(123,228,149,0.7)";
  ctx.beginPath();
  ctx.roundRect(110, bb.minY, 680, bb.maxY - bb.minY, 26);
  ctx.stroke();

  // Topmost frontliner reference line
  ctx.setLineDash([6, 8]);
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.moveTo(30, fl);
  ctx.lineTo(WORLD.w - 30, fl);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.globalAlpha = Math.max(0.5, alpha);
  ctx.font = "bold 20px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(160,200,255,0.9)";
  ctx.fillText("FRONT", 124, fb.minY + 24);
  ctx.fillStyle = "rgba(160,240,185,0.9)";
  ctx.fillText("BACK", 124, bb.minY + 24);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "bold 15px system-ui, sans-serif";
  ctx.fillText(`front line y=${Math.round(fl)}`, WORLD.w - 124, fl - 8);

  if (canMove) {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = "bold 22px system-ui, sans-serif";
    ctx.fillText("Reposition — drag heroes inside their band", WORLD.w / 2, Math.max(80, fb.minY - 28));
  }
  ctx.restore();
}

function drawHeroes(ctx, game, t) {
  for (const h of game.heroes) {
    if (!h.alive || !h.active) continue;
    const r = h.def.front ? 44 : 36;

    // debug: vision range
    const vr = h.def.vision || 480;
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.setLineDash([14, 10]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = h.def.color;
    ctx.beginPath();
    ctx.arc(h.x, h.y, vr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.055;
    ctx.fillStyle = h.def.color;
    ctx.beginPath();
    ctx.arc(h.x, h.y, vr, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`VISION ${vr}`, h.x, h.y - vr - 8);
    ctx.restore();

    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(h.x, h.y + r * 0.9, r * 0.9, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();

    // shield ring
    if (h.shield > 0) {
      ctx.strokeStyle = "rgba(110,168,255,0.9)";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(h.x, h.y, r + 10 + Math.sin(t * 6) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (h.atkBuffTimer > 0) {
      ctx.strokeStyle = "rgba(255,159,67,0.8)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(h.x, h.y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (game.draggingHero === h) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(h.x, h.y, r + 16, 0, Math.PI * 2);
      ctx.stroke();
    }

    // body
    ctx.fillStyle = h.def.color;
    ctx.beginPath();
    ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.arc(h.x - r * 0.25, h.y - r * 0.3, r * 0.45, 0, Math.PI * 2);
    ctx.fill();

    // simple initial
    ctx.fillStyle = "#101522";
    ctx.font = `bold ${Math.round(r * 0.85)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(h.def.name[0], h.x, h.y + 2);

    // HP bar
    hpBar(ctx, h.x - 50, h.y - r - 26, 100, 11, h.hp / h.maxHp, "#7be495", h.shield > 0 ? "#6ea8ff" : null, h.maxHp ? h.shield / h.maxHp : 0);
    // name
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.font = "bold 15px system-ui, sans-serif";
    ctx.fillText(h.name, h.x, h.y + r + 24);
  }
}

function drawEnemies(ctx, game) {
  for (const e of game.enemies) {
    if (!e.alive) continue;
    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + e.r * 0.9, e.r * 0.85, e.r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = e.color;
    ctx.beginPath();
    if (e.isBoss || e.isMiniBoss) {
      // spiky silhouette for bosses
      const spikes = 9;
      for (let i = 0; i < spikes * 2; i++) {
        const ang = (Math.PI * i) / spikes;
        const rr = i % 2 === 0 ? e.r : e.r * 0.78;
        const px = e.x + Math.cos(ang) * rr;
        const py = e.y + Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    }
    ctx.fill();

    // eyes
    ctx.fillStyle = "#1a1020";
    ctx.beginPath();
    ctx.arc(e.x - e.r * 0.28, e.y - e.r * 0.05, e.r * 0.12, 0, Math.PI * 2);
    ctx.arc(e.x + e.r * 0.28, e.y - e.r * 0.05, e.r * 0.12, 0, Math.PI * 2);
    ctx.fill();

    if (e.stun > 0) {
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.font = "bold 14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("✦", e.x, e.y - e.r - 12);
    }

    hpBar(ctx, e.x - e.r, e.y - e.r - 12, e.r * 2, e.isBoss ? 8 : 6, e.hp / e.maxHp, e.isBoss ? "#ff4d6d" : e.isMiniBoss ? "#ff9f43" : "#ff6b6b");
  }
}

function hpBar(ctx, x, y, w, h, pct, color, extraColor = null, extraPct = 0) {
  pct = Math.max(0, Math.min(1, pct));
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.beginPath();
  ctx.roundRect(x - 1, y - 1, w + 2, h + 2, 4);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w * pct), h, 3);
  ctx.fill();
  if (extraColor && extraPct > 0) {
    ctx.fillStyle = extraColor;
    ctx.beginPath();
    ctx.roundRect(x + w * pct, y, Math.min(w * extraPct, w * (1 - pct)), h, 2);
    ctx.fill();
  }
}

function drawFx(ctx, game, t) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const f of game.fx) {
    const k = f.t / (f.life || 0.8);
    const alpha = Math.max(0, 1 - k);
    if (f.type === "burst") {
      ctx.globalAlpha = alpha * 0.7;
      ctx.strokeStyle = f.color || "#fff";
      ctx.lineWidth = 5 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(f.x, f.y, (f.r || 40) * (0.3 + k * 0.9), 0, Math.PI * 2);
      ctx.stroke();
    } else if (f.type === "hit") {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = f.color || "#fff";
      ctx.beginPath();
      ctx.arc(f.x, f.y, 8 + k * 10, 0, Math.PI * 2);
      ctx.fill();
    } else if (f.type === "float" || f.type === "text") {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = f.color || "#fff";
      ctx.font = f.type === "text" ? "bold 30px system-ui, sans-serif" : "bold 22px system-ui, sans-serif";
      ctx.fillText(f.text, f.x, f.y - k * 46);
    } else if (f.type === "wave") {
      ctx.globalAlpha = Math.min(1, alpha * 2);
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.font = "900 52px system-ui, sans-serif";
      ctx.fillText(f.text, WORLD.w / 2, 380);
    }
  }
  ctx.globalAlpha = 1;
}

function drawVignette(ctx) {
  const v = ctx.createRadialGradient(WORLD.w / 2, WORLD.h / 2, WORLD.h * 0.35, WORLD.w / 2, WORLD.h / 2, WORLD.h * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
}
