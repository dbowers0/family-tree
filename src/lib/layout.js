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
    /* Only absorb a spouse who has no parents of their own here. Someone who
       married in has nowhere else to be, so they belong beside their partner.
       But a spouse whose own parents are in the tree has to be drawn under
       them — absorbing them means the branch that gets there first wins, and
       the loser's parent and sibling links disappear from the chart entirely
       while still existing in the data. Two families both documented is
       exactly the case where you least want a relationship to vanish, so the
       couple is split and the marriage is drawn as a connector instead. */
    const collect = (cur) => {
      unionsOf(cur).forEach((u) => {
        const sp = u.partners.find((q) => q && q !== cur);
        if (sp && !placed.has(sp) && !childUnion[sp]) {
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

  const roots = [];
  Object.keys(people).forEach((pid) => {
    if (!childUnion[pid] && !placed.has(pid) && !chainHasParents(pid)) roots.push(buildStruct(pid));
  });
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
  const drawnChild = new Set();      // `${unionId}:${childId}` pairs with a drawn rail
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
      const dropX = (first + last) / 2;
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

  /* Final pass 2: parent → child links the layout couldn't draw in place.
     Every person is drawn exactly once, so a couple belongs to whichever
     branch reaches them first. Give a married-in spouse their own parents and
     that spouse is already placed by the time their parents are walked — the
     children list comes back empty and the relationship silently disappears
     from the chart while still existing in the data. A drawn line that travels
     a long way is much better than a missing one, so route it explicitly and
     mark it so the renderer can show it as a cross-link. */
  let lane = 0;
  unions.forEach((u) => {
    const parentNodes = u.partners.map((q) => nodeMap[q]).filter(Boolean);
    if (!parentNodes.length) return;

    u.children.forEach((c) => {
      if (drawnChild.has(`${u.id}:${c.personId}`)) return;
      const kid = nodeMap[c.personId];
      if (!kid) return;                       // inside a collapsed branch

      const px = parentNodes.reduce((sum, n) => sum + n.x + CW / 2, 0) / parentNodes.length;
      const py = Math.max(...parentNodes.map((n) => n.y));
      const kx = kid.x + CW / 2;

      // leave from the edge facing the child, and travel in a lane of its own
      // so several rescued links don't stack on top of each other
      const goingDown = kid.y >= py;
      const startY = goingDown ? py + CH : py;
      const endY   = goingDown ? kid.y : kid.y + CH;
      const midY   = goingDown
        ? startY + 26 + (lane % 4) * 9
        : startY - 26 - (lane % 4) * 9;
      lane++;

      links.push({
        pts: [[px, startY], [px, midY], [kx, midY], [kx, endY]],
        relation: c.relation, union: u, crossLink: true,
      });
      connectedUnions.add(u.id);
    });
  });

  return { nodes, links, marriages, w: Math.max(maxX + 60, 600), h: Math.max(maxY + 80, 400) };
};
