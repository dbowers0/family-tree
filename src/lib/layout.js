/* ================= Org-chart layout engine =================
   Input: tree data { people, unions } + a Set of collapsed person ids.
   Output: { nodes, links, marriages, w, h } — absolutely positioned cards
   plus SVG connector geometry.
============================================================= */

export const CW = 176, CH = 92, SG = 44, HG = 28, VG = 96, TOP = 30;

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

  // Build structure tree (decides which card acts as anchor vs spouse)
  const buildStruct = (pid) => {
    placed.add(pid);
    const us = unionsOf(pid);
    const spouses = []; // {id, unionId}
    const blocks = []; // {union, kids: [struct]}
    us.forEach((u) => {
      const sp = u.partners.find((q) => q && q !== pid);
      if (sp && !placed.has(sp)) { placed.add(sp); spouses.push({ id: sp, unionId: u.id }); }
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
    return { pid, spouses, blocks };
  };

  const roots = [];
  Object.keys(people).forEach((pid) => {
    if (!childUnion[pid] && !placed.has(pid)) roots.push(buildStruct(pid));
  });
  // Anyone still unplaced (cycles/odd data): render as extra roots
  Object.keys(people).forEach((pid) => { if (!placed.has(pid)) roots.push(buildStruct(pid)); });

  const measure = (s) => {
    const n = 1 + s.spouses.length;
    s.unitW = n * CW + (n - 1) * SG;
    let cw = 0, count = 0;
    s.blocks.forEach((b) => b.kids.forEach((k) => { cw += measure(k); count++; }));
    s.childW = count ? cw + (count - 1) * HG : 0;
    s.width = Math.max(s.unitW, s.childW);
    return s.width;
  };
  roots.forEach(measure);

  const nodes = [], links = [], marriages = [];
  let maxX = 0, maxY = 0;

  const place = (s, x, depth) => {
    const y = TOP + depth * (CH + VG);
    const unitX = x + (s.width - s.unitW) / 2;
    const centers = {};
    const cardIds = [s.pid, ...s.spouses.map((sp) => sp.id)];
    cardIds.forEach((id, i) => {
      const cx = unitX + i * (CW + SG);
      nodes.push({ id, x: cx, y, anchor: id === s.pid });
      centers[id] = cx + CW / 2;
      maxX = Math.max(maxX, cx + CW); maxY = Math.max(maxY, y + CH);
    });
    // marriage connectors: first spouse gets the classic mid-line; further
    // spouses (2nd wife etc.) connect to the anchor via a top arc so co-spouses
    // are never drawn as married to each other
    s.spouses.forEach((sp, si) => {
      const u = unions.find((q) => q.id === sp.unionId);
      if (si === 0) {
        const x1 = unitX + CW, x2 = x1 + SG;
        marriages.push({ x1, x2, y: y + CH / 2, union: u });
      } else {
        const aTop = y - 10 - (si - 1) * 8;
        links.push({ pts: [[centers[s.pid], y], [centers[s.pid], aTop], [centers[sp.id], aTop], [centers[sp.id], y]], union: u, arc: true });
      }
    });
    s.centerX = centers[s.pid];
    // children
    let cx0 = x + (s.width - s.childW) / 2;
    s.blocks.forEach((b, bi) => {
      const kidCenters = [];
      b.kids.forEach((k) => { place(k, cx0, depth + 1); kidCenters.push(k.centerX); cx0 += k.width + HG; });
      const sp = s.spouses.find((q) => q.unionId === b.union.id);
      const spIdx = sp ? cardIds.indexOf(sp.id) : -1;
      // origin of the drop line
      let ox, oy;
      if (spIdx === 1) { ox = unitX + CW + SG / 2; oy = y + CH / 2; } // between anchor & first spouse
      else if (spIdx > 1) { ox = centers[sp.id]; oy = y + CH; }        // under that spouse's card
      else { ox = centers[s.pid]; oy = y + CH; }                        // single/unknown partner
      const railY = y + CH + 18 + bi * 14;
      const busY = TOP + (depth + 1) * (CH + VG) - 22;
      const first = kidCenters[0], last = kidCenters[kidCenters.length - 1];
      const dropX = (first + last) / 2;
      links.push({ pts: [[ox, oy], [ox, railY], [dropX, railY], [dropX, busY]], union: b.union });
      kidCenters.forEach((kc, ki) => {
        links.push({ pts: [[kc, busY], [kc, busY + 22]], relation: b.union.children.find((c) => c.personId === b.kids[ki].pid)?.relation });
        links.push({ pts: [[Math.min(dropX, kc), busY], [Math.max(dropX, kc), busY]] });
      });
    });
  };

  let rx = 30;
  roots.forEach((r) => { place(r, rx, 0); rx += r.width + 80; });
  return { nodes, links, marriages, w: Math.max(maxX + 60, 600), h: Math.max(maxY + 80, 400) };
};
