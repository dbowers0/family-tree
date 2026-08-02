/* ================= Org-chart layout engine =================
   Input: tree data { people, unions } + a Set of collapsed person ids.
   Output: { nodes, links, marriages, w, h } — absolutely positioned cards
   plus SVG connector geometry.
============================================================= */

// Card height fits the fullest realistic card — a two-line name, dates and an
// occupation — and content is centred vertically, so a name-only card reads as
// balanced rather than top-heavy with a void beneath. The collapse control sits
// on the bottom edge rather than eating height inside every card.
export const CW = 190, CH = 148, SG = 44, HG = 28, VG = 100, TOP = 30;

/* Subset of the tree for "focus" mode: one person plus their parents,
   spouses, and children. Siblings are intentionally left out — clicking a
   parent refocuses on them, which reveals the siblings as their children. */
export const focusSubset = (data, fid) => {
  const people = {};
  const unions = [];
  const add = (pid) => { if (pid && data.people[pid]) people[pid] = data.people[pid]; };
  add(fid);
  const parentU = data.unions.find((u) => u.children.some((c) => c.personId === fid));
  if (parentU) {
    parentU.partners.forEach(add);
    unions.push({ ...parentU, children: parentU.children.filter((c) => c.personId === fid) });
  }
  data.unions.forEach((u) => {
    if (!u.partners.includes(fid)) return;
    u.partners.forEach(add);
    u.children.forEach((c) => add(c.personId));
    unions.push({ ...u });
  });
  return { people, unions };
};

export const buildLayout = (data, collapsedSet) => {
  const { people, unions } = data;
  const childUnion = {};
  unions.forEach((u) => u.children.forEach((c) => { childUnion[c.personId] = u.id; }));
  const unionsOf = (pid) => unions.filter((u) => u.partners.includes(pid));

  const placed = new Set();

  // Mark an entire hidden subtree (descendants + their spouses) as placed
  // so collapsed branches don't resurface as extra roots
  const hideDescendants = (pid) => {
    unionsOf(pid).forEach((u) => {
      u.partners.forEach((q) => placed.add(q));
      u.children.forEach((c) => {
        if (!placed.has(c.personId)) { placed.add(c.personId); hideDescendants(c.personId); }
      });
    });
  };

  // Build structure tree. The anchor is the blood-line member; their spouses —
  // and those spouses' other spouses (chains like Jane–Bob–Carol) — are all
  // grouped into the same card row, each placed next to their partner.
  const buildStruct = (pid) => {
    placed.add(pid);
    const spouses = []; // {id, unionId, partner}
    const collect = (cur) => {
      unionsOf(cur).forEach((u) => {
        const sp = u.partners.find((q) => q && q !== cur);
        if (sp && !placed.has(sp)) {
          placed.add(sp);
          spouses.push({ id: sp, unionId: u.id, partner: cur });
          collect(sp); // pull the spouse's other spouses into this unit too
        }
      });
    };
    collect(pid);
    const unitIds = [pid, ...spouses.map((s2) => s2.id)];
    const blocks = []; // {union, kids: [struct]} — children of ANY unit member
    const seenU = new Set();
    unitIds.forEach((member) => {
      unionsOf(member).forEach((u) => {
        if (seenU.has(u.id)) return;
        seenU.add(u.id);
        if (!collapsedSet.has(pid)) {
          const kids = [];
          u.children.forEach((c) => { if (!placed.has(c.personId)) kids.push(buildStruct(c.personId)); });
          if (kids.length) blocks.push({ union: u, kids });
        } else {
          u.children.forEach((c) => {
            if (!placed.has(c.personId)) { placed.add(c.personId); hideDescendants(c.personId); }
          });
        }
      });
    });
    return { pid, spouses, blocks };
  };

  // True roots are parentless people whose spouse-chain is also parentless.
  // A married-in spouse (no parents, but partner has parents) must NOT seed a
  // root — they'll be placed beside their partner deeper in the tree.
  const chainHasParents = (pid) => {
    const seen = new Set([pid]);
    const stack = [pid];
    while (stack.length) {
      const cur = stack.pop();
      for (const u of unionsOf(cur)) {
        for (const q of u.partners) {
          if (q && !seen.has(q)) {
            if (childUnion[q]) return true;
            seen.add(q); stack.push(q);
          }
        }
      }
    }
    return false;
  };

  /* How many people hang below someone: descendants, plus spouses and their
     descendants. It never climbs upward, because unionsOf only returns unions
     where the person is a partner — never the one where they're a child — so
     this measures a single family line, not the whole connected component.

     Expanding spouses as well as counting them makes the number identical for
     everyone in the same couple, which matters below: it means partners tie
     rather than one of them jumping ahead of the other. */
  const branchSize = (pid) => {
    const seen = new Set();
    const walk = (q) => {
      if (seen.has(q)) return;
      seen.add(q);
      unionsOf(q).forEach((u) => {
        u.partners.forEach((p2) => { if (p2) walk(p2); });
        u.children.forEach((c) => walk(c.personId));
      });
    };
    walk(pid);
    return seen.size;
  };

  const roots = [];
  const rootPids = Object.keys(people).filter((pid) => !childUnion[pid] && !chainHasParents(pid));

  /* Build the biggest family line first. A couple is claimed by whichever
     branch reaches them first, so this order quietly decides which spouse
     keeps their place among their own siblings — and it used to be decided by
     nothing more than the order of keys in the stored object, which is why
     adding two people could move somebody clear across the chart.

     Sorting by size makes it deterministic and picks the better outcome: the
     larger line has more relatives that would be torn apart, while a small
     stranded parent couple is exactly the shape the lift pass below can put
     back where it belongs. Partners tie and the sort is stable, so trees with
     no competing lines keep exactly the arrangement they had. Placement order
     is left untouched, so branches still appear left to right as before. */
  const built = new Map();
  [...rootPids]
    .sort((a, b) => branchSize(b) - branchSize(a))
    .forEach((pid) => { if (!placed.has(pid)) built.set(pid, buildStruct(pid)); });
  rootPids.forEach((pid) => { if (built.has(pid)) roots.push(built.get(pid)); });
  // Anyone still unplaced (odd data, collapsed edge cases): render as extra roots
  Object.keys(people).forEach((pid) => {
    if (!childUnion[pid] && !placed.has(pid)) roots.push(buildStruct(pid));
  });
  Object.keys(people).forEach((pid) => { if (!placed.has(pid)) roots.push(buildStruct(pid)); });

  /* ---- contour-based (tidy tree) measurement ----
     Each subtree tracks its left/right silhouette per generation row, so a
     deep-but-narrow branch can tuck in next to a wide-but-shallow one
     instead of reserving a huge empty rectangle. */
  const buildContours = (s) => {
    const n = 1 + s.spouses.length;
    s.unitW = n * CW + (n - 1) * SG;
    const kids = [];
    s.blocks.forEach((b) => b.kids.forEach((k) => kids.push(k)));
    s.kidsFlat = kids;
    if (!kids.length) {
      s.off = []; s.unitOff = 0;
      s.contL = [0]; s.contR = [s.unitW];
      return;
    }
    let mergedL = null, mergedR = null;
    const offs = [];
    kids.forEach((k, i) => {
      buildContours(k);
      if (i === 0) {
        offs.push(0);
        mergedL = k.contL.slice();
        mergedR = k.contR.slice();
      } else {
        let shift = 0;
        const depth = Math.min(mergedR.length, k.contL.length);
        for (let d = 0; d < depth; d++) shift = Math.max(shift, mergedR[d] + HG - k.contL[d]);
        offs.push(shift);
        for (let d = 0; d < k.contR.length; d++) {
          if (d < mergedR.length) {
            mergedR[d] = Math.max(mergedR[d], k.contR[d] + shift);
            mergedL[d] = Math.min(mergedL[d], k.contL[d] + shift);
          } else {
            mergedR.push(k.contR[d] + shift);
            mergedL.push(k.contL[d] + shift);
          }
        }
      }
    });
    s.off = offs;
    const unitCenter = (k, o) => o + k.unitOff + k.unitW / 2;
    const mid = (unitCenter(kids[0], offs[0]) + unitCenter(kids[kids.length - 1], offs[offs.length - 1])) / 2;
    s.unitOff = mid - s.unitW / 2;
    s.contL = [s.unitOff, ...mergedL];
    s.contR = [s.unitOff + s.unitW, ...mergedR];
  };
  roots.forEach(buildContours);

  const nodes = [], links = [], marriages = [];
  const connectedUnions = new Set(); // unions that already have a visible connector
  const drawnChild = new Set();      // `${unionId}:${childId}` pairs with a visible rail
  let maxX = 0, maxY = 0;

  const place = (s, originX, depth) => {
    const y = TOP + depth * (CH + VG);
    const unitX = originX + s.unitOff;
    const centers = {};
    const cardIds = [s.pid, ...s.spouses.map((sp) => sp.id)];
    cardIds.forEach((id, i) => {
      const cx = unitX + i * (CW + SG);
      nodes.push({ id, x: cx, y, anchor: id === s.pid });
      centers[id] = cx + CW / 2;
      maxX = Math.max(maxX, cx + CW); maxY = Math.max(maxY, y + CH);
    });
    // marriage connectors: adjacent partners get the classic mid-line;
    // non-adjacent ones (a 3rd spouse etc.) get a top arc — co-spouses are
    // never drawn as married to each other
    let arcN = 0;
    s.spouses.forEach((sp) => {
      const u = unions.find((q) => q.id === sp.unionId);
      connectedUnions.add(u.id);
      const lo = Math.min(cardIds.indexOf(sp.partner), cardIds.indexOf(sp.id));
      const hi = Math.max(cardIds.indexOf(sp.partner), cardIds.indexOf(sp.id));
      if (hi - lo === 1) {
        const x1 = unitX + lo * (CW + SG) + CW, x2 = x1 + SG;
        marriages.push({ x1, x2, y: y + CH / 2, union: u });
      } else {
        const aTop = y - 12 - arcN++ * 10;
        links.push({ pts: [[centers[sp.partner], y], [centers[sp.partner], aTop], [centers[sp.id], aTop], [centers[sp.id], y]], union: u, arc: true });
        marriages.push({ x1: (centers[sp.partner] + centers[sp.id]) / 2, x2: (centers[sp.partner] + centers[sp.id]) / 2, y: aTop, union: u });
      }
    });
    s.centerX = centers[s.pid];
    // children: place at contour offsets, then draw each union's rails
    s.kidsFlat.forEach((k, i) => place(k, originX + s.off[i], depth + 1));
    s.blocks.forEach((b, bi) => {
      const kidCenters = b.kids.map((k) => k.centerX);
      // origin of the drop line: between the couple if they're adjacent,
      // otherwise under the involved card furthest from the anchor
      const idxs = b.union.partners.map((q) => cardIds.indexOf(q)).filter((i) => i >= 0).sort((a, b2) => a - b2);
      let ox, oy;
      if (idxs.length === 2 && idxs[1] - idxs[0] === 1) {
        ox = unitX + idxs[0] * (CW + SG) + CW + SG / 2; oy = y + CH / 2;
      } else if (idxs.length >= 1) {
        ox = unitX + idxs[idxs.length - 1] * (CW + SG) + CW / 2; oy = y + CH;
      } else { ox = centers[s.pid]; oy = y + CH; }
      const railY = y + CH + 18 + bi * 14;
      const busY = TOP + (depth + 1) * (CH + VG) - 22;
      const first = kidCenters[0], last = kidCenters[kidCenters.length - 1];
      /* Drop straight down out of the couple wherever the children's bus
         passes beneath them. Centring the drop between the first and last
         child instead used to send the line sliding sideways before it fell —
         up to a couple of hundred pixels, landing it in the middle of an
         unrelated branch and adding a horizontal run that had no meaning.
         Only when the couple sits outside their children's span does the line
         need to travel, and then it goes no further than the nearest end. */
      const lo = Math.min(first, last), hi = Math.max(first, last);
      const dropX = Math.min(Math.max(ox, lo), hi);
      links.push({ pts: [[ox, oy], [ox, railY], [dropX, railY], [dropX, busY]], union: b.union });
      kidCenters.forEach((kc, ki) => {
        links.push({ pts: [[kc, busY], [kc, busY + 22]], relation: b.union.children.find((c) => c.personId === b.kids[ki].pid)?.relation });
        links.push({ pts: [[Math.min(dropX, kc), busY], [Math.max(dropX, kc), busY]] });
        drawnChild.add(`${b.union.id}:${b.kids[ki].pid}`);
      });
    });
  };

  let rx = 30;
  roots.forEach((r) => {
    const minL = Math.min(...r.contL);
    const maxR = Math.max(...r.contR);
    place(r, rx - minL, 0);
    rx += (maxR - minL) + 80;
  });

  // Final pass: any marriage that still has no connector (e.g. the multi-spouse
  // person married into the family, or the second spouse was placed elsewhere)
  // gets a routed line between the two partners wherever they ended up.
  const nodeMap = {};
  nodes.forEach((n) => { nodeMap[n.id] = n; });
  let extra = 0;
  unions.forEach((u) => {
    if (u.partners.length !== 2 || connectedUnions.has(u.id)) return;
    const a = nodeMap[u.partners[0]], b = nodeMap[u.partners[1]];
    if (!a || !b) return; // a partner is inside a collapsed branch
    const ax = a.x + CW / 2, bx = b.x + CW / 2;
    const topY = Math.min(a.y, b.y) - 14 - (extra++ % 3) * 10;
    links.push({ pts: [[ax, a.y], [ax, topY], [bx, topY], [bx, b.y]], union: u, arc: true });
    marriages.push({ x1: (ax + bx) / 2, x2: (ax + bx) / 2, y: topY, union: u });
    connectedUnions.add(u.id);
  });

  /* ---- Parent links the downward walk couldn't draw ----
     Everyone is drawn once, so a couple belongs to whichever branch reaches
     them first. Give a married-in spouse parents of their own and those
     parents have no path down to their child — they start a separate root
     column, and the relationship vanishes from the chart while still existing
     in the data.

     The engine only ever grew downward. This pass lets it grow up: if the
     stranded parents have nothing drawn beneath them — the normal case just
     after you add a spouse's parents — lift them into the row directly above
     their child, where they read as an ordinary parent couple. That keeps the
     couple side by side AND puts each of them under their own family, which
     is only possible because the row above has room. When it doesn't, or when
     those parents anchor a branch of their own that would be torn apart by
     moving them, fall back to a faint connector so the link is at least
     visible. Nothing is ever silently dropped. */

  // does this person already have descendants drawn below them?
  const hasDrawnDescendants = (q) =>
    unions.some((v) => v.partners.includes(q) &&
      v.children.some((c) => drawnChild.has(`${v.id}:${c.personId}`)));
  // are they themselves hanging off a rail from their own parents?
  const drawnAsChild = (q) => {
    const cu = childUnion[q];
    return cu ? drawnChild.has(`${cu}:${q}`) : false;
  };
  const collidesAt = (x, y, exempt) =>
    nodes.some((n) => !exempt.has(n.id) &&
      Math.abs(n.y - y) < CH && x < n.x + CW + HG && n.x < x + CW + HG);

  const detours = [];   // links that need routing, collected before drawing
  unions.forEach((u) => {
    u.children.forEach((c) => {
      if (drawnChild.has(`${u.id}:${c.personId}`)) return;
      const kid = nodeMap[c.personId];
      if (!kid) return;                                   // collapsed away
      const pnodes = u.partners.map((q) => nodeMap[q]).filter(Boolean);
      if (!pnodes.length) return;

      const ids = new Set(pnodes.map((n) => n.id));
      const targetY = kid.y - (CH + VG);
      const liftable = pnodes.length === u.partners.length &&
        u.partners.every((q) => !hasDrawnDescendants(q) && !drawnAsChild(q)) &&
        targetY >= TOP;

      if (liftable) {
        const left = Math.min(...pnodes.map((n) => n.x));
        const span = Math.max(...pnodes.map((n) => n.x)) + CW - left;
        const targetX = kid.x + CW / 2 - span / 2;
        const clash = pnodes.some((n) => collidesAt(n.x - left + targetX, targetY, ids));
        if (!clash) {
          const dx = targetX - left, dy = targetY - pnodes[0].y;
          pnodes.forEach((n) => { n.x += dx; n.y += dy; });
          // their marriage line and any arcs travel with them
          const theirs = new Set(unions.filter((v) => v.partners.some((q) => ids.has(q))).map((v) => v.id));
          marriages.forEach((m) => {
            if (m.union && theirs.has(m.union.id)) { m.x1 += dx; m.x2 += dx; m.y += dy; }
          });
          links.forEach((l) => {
            if (l.union && theirs.has(l.union.id)) l.pts = l.pts.map(([x, y]) => [x + dx, y + dy]);
          });

          const cxs = pnodes.map((n) => n.x + CW / 2);
          const ox = (Math.min(...cxs) + Math.max(...cxs)) / 2;
          const oy = targetY + (pnodes.length === 2 ? CH / 2 : CH);
          const busY = kid.y - 22, kx = kid.x + CW / 2;
          links.push({ pts: [[ox, oy], [ox, busY], [kx, busY], [kx, kid.y]], union: u, relation: c.relation });
          drawnChild.add(`${u.id}:${c.personId}`);
          connectedUnions.add(u.id);
          pnodes.forEach((n) => { maxX = Math.max(maxX, n.x + CW); maxY = Math.max(maxY, n.y + CH); });
          return;
        }
      }

      // couldn't lift them — note it, and route them all together below
      detours.push({
        union: u,
        relation: c.relation,
        px: pnodes.reduce((sum, n) => sum + n.x + CW / 2, 0) / pnodes.length,
        py: Math.max(...pnodes.map((n) => n.y)),
        kx: kid.x + CW / 2,
        ky: kid.y,
      });
      connectedUnions.add(u.id);
    });
  });

  /* A child sitting in the row directly below its parents is the ordinary
     case — it is only here because some other branch got to it first, not
     because anything about the relationship is unusual. So draw it exactly
     like a normal rail, on the same bus as its siblings. Since the siblings'
     bus is at the same height and belongs to the same union, the two runs
     join into a single continuous line rather than two lines at different
     levels doing the same job.

     Anything spanning more than one generation still needs its own channel. */
  const sameRowBus = (d) => d.ky === d.py + CH + VG;

  const CHANNEL = 34, CHANNEL_GAP = 11;
  const byGap = new Map();
  detours.forEach((d) => {
    d.lower = Math.max(d.py, d.ky);           // the gap sits above the lower end
    if (sameRowBus(d)) return;                // rides the sibling bus instead
    if (!byGap.has(d.lower)) byGap.set(d.lower, []);
    byGap.get(d.lower).push(d);
  });

  byGap.forEach((list) => {
    list.forEach((d) => { d.l = Math.min(d.px, d.kx); d.r = Math.max(d.px, d.kx); });
    list.sort((a, b) => a.l - b.l);
    const laneEnd = [];                        // rightmost x used by each level
    list.forEach((d) => {
      let i = laneEnd.findIndex((end) => d.l > end + HG);
      if (i === -1) { i = laneEnd.length; laneEnd.push(d.r); } else laneEnd[i] = d.r;
      d.lane = i;
    });
  });

  detours.forEach((d) => {
    if (sameRowBus(d)) {
      const busY = d.ky - 22;
      links.push({
        pts: [[d.px, d.py + CH], [d.px, busY], [d.kx, busY], [d.kx, d.ky]],
        union: d.union, relation: d.relation,
      });
      return;
    }
    const midY = d.lower - CHANNEL - d.lane * CHANNEL_GAP;
    const down = d.ky >= d.py;
    const startY = down ? d.py + CH : d.py;
    const endY = down ? d.ky : d.ky + CH;
    links.push({
      pts: [[d.px, startY], [d.px, midY], [d.kx, midY], [d.kx, endY]],
      union: d.union, relation: d.relation, crossLink: true,
    });
  });

  return { nodes, links, marriages, w: Math.max(maxX + 60, 600), h: Math.max(maxY + 80, 400) };
};
