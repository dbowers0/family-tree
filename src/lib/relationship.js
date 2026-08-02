/* ================= Relationship finder =================
   Works out how two people are related by finding their closest common
   ancestor and measuring how many generations each one sits below it.

     both 1 away              -> siblings
     0 and N                  -> direct line (parent, grandparent, ...)
     1 and N                  -> aunt/uncle, or niece/nephew the other way
     both 2+                  -> cousins; degree = min-1, removed = difference

   Adopted children are treated exactly like any other relative, so an
   adopted child's uncle is simply "your uncle". Step links are kept out of
   the blood walk and handled separately.
==================================================== */

import { fullName } from "./model";

const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth",
                 "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];

const timesRemoved = (n) =>
  n === 1 ? "once removed" : n === 2 ? "twice removed" : n === 3 ? "three times removed" : `${n} times removed`;

const greats = (n) => (n > 0 ? "great-".repeat(n) : "");

const ordinal = (n) => ORDINAL[n] ?? `${n}th`;

/* pick the term matching this person's gender */
const G = (p, male, female, neutral) =>
  p?.gender === "male" ? male : p?.gender === "female" ? female : neutral;

/* ---------- adjacency ---------- */

export function buildIndex(data) {
  const parents = new Map();  // childId  -> [{ id, relation }]
  const children = new Map(); // parentId -> [{ id, relation }]
  const spouses = new Map();  // personId -> [{ id, union }]

  for (const u of data.unions ?? []) {
    const partners = u.partners ?? [];
    for (const p of partners) {
      if (!spouses.has(p)) spouses.set(p, []);
      for (const q of partners) if (q !== p) spouses.get(p).push({ id: q, union: u });
    }
    for (const c of u.children ?? []) {
      const relation = c.relation ?? "biological";
      if (!parents.has(c.personId)) parents.set(c.personId, []);
      for (const p of partners) {
        parents.get(c.personId).push({ id: p, relation, unionId: u.id });
        if (!children.has(p)) children.set(p, []);
        children.get(p).push({ id: c.personId, relation, unionId: u.id });
      }
    }
  }
  return { parents, children, spouses };
}

const lineage = (idx, pid) => (idx.parents.get(pid) ?? []).filter((p) => p.relation !== "step");

/* every ancestor reachable by blood/adoption, with distance and the step back down */
function ancestorMap(start, idx) {
  const seen = new Map([[start, { dist: 0, from: null }]]);
  let frontier = [start], d = 0;
  while (frontier.length) {
    d++;
    const next = [];
    for (const cur of frontier) {
      for (const p of lineage(idx, cur)) {
        if (!seen.has(p.id)) { seen.set(p.id, { dist: d, from: cur }); next.push(p.id); }
      }
    }
    frontier = next;
  }
  return seen;
}

/* chain of ids from `person` up to `ancestor` */
function chainUp(map, ancestorId) {
  const out = [];
  let cur = ancestorId;
  while (cur != null) {
    out.push(cur);
    cur = map.get(cur)?.from ?? null;
  }
  return out.reverse(); // ancestor last -> flip so it reads person ... ancestor
}

function closestCommon(a, b, idx) {
  const A = ancestorMap(a, idx), B = ancestorMap(b, idx);
  let best = null;
  for (const [id, ra] of A) {
    const rb = B.get(id);
    if (!rb) continue;
    const score = ra.dist + rb.dist;
    const spread = Math.max(ra.dist, rb.dist);
    if (!best || score < best.score || (score === best.score && spread < best.spread)) {
      best = { id, da: ra.dist, db: rb.dist, score, spread };
    }
  }
  return best ? { ...best, A, B } : null;
}

/* ---------- blood label ---------- */

function bloodLabel(da, db, personB, sharedParents, parentCountA, parentCountB) {
  // B is an ancestor of A
  if (db === 0) {
    if (da === 1) return G(personB, "father", "mother", "parent");
    if (da === 2) return G(personB, "grandfather", "grandmother", "grandparent");
    return greats(da - 2) + G(personB, "grandfather", "grandmother", "grandparent");
  }
  // B is a descendant of A
  if (da === 0) {
    if (db === 1) return G(personB, "son", "daughter", "child");
    if (db === 2) return G(personB, "grandson", "granddaughter", "grandchild");
    return greats(db - 2) + G(personB, "grandson", "granddaughter", "grandchild");
  }
  // siblings
  if (da === 1 && db === 1) {
    const half = sharedParents === 1 && parentCountA >= 2 && parentCountB >= 2;
    return (half ? "half-" : "") + G(personB, "brother", "sister", "sibling");
  }
  // aunt / uncle  (B sits one generation below the common ancestor)
  if (db === 1) return greats(da - 2) + G(personB, "uncle", "aunt", "aunt or uncle");
  // niece / nephew (A sits one generation below)
  if (da === 1) return greats(db - 2) + G(personB, "nephew", "niece", "nibling");
  // cousins
  const degree = Math.min(da, db) - 1;
  const removed = Math.abs(da - db);
  return `${ordinal(degree)} cousin${removed ? " " + timesRemoved(removed) : ""}`;
}

/* ---------- in-law helper ---------- */

function inLawTerm(bloodRel, personB) {
  if (/(^|-)(brother|sister|sibling)$/.test(bloodRel)) return G(personB, "brother-in-law", "sister-in-law", "sibling-in-law");
  if (/(father|mother|parent)$/.test(bloodRel) && !/grand/.test(bloodRel)) return G(personB, "father-in-law", "mother-in-law", "parent-in-law");
  if (/^(son|daughter|child)$/.test(bloodRel)) return G(personB, "son-in-law", "daughter-in-law", "child-in-law");
  return null;
}

/* ---------- main ---------- */

export function findRelationship(data, aId, bId) {
  const people = data.people ?? {};
  const A = people[aId], B = people[bId];
  if (!A || !B) return null;
  if (aId === bId) return { label: "the same person", kind: "self" };

  const idx = buildIndex(data);
  const nameA = fullName(A), nameB = fullName(B);

  const common = closestCommon(aId, bId, idx);
  let blood = null;
  if (common) {
    const parentsA = new Set(lineage(idx, aId).map((p) => p.id));
    const parentsB = new Set(lineage(idx, bId).map((p) => p.id));
    const shared = [...parentsA].filter((p) => parentsB.has(p)).length;
    const label = bloodLabel(common.da, common.db, B, shared, parentsA.size, parentsB.size);
    blood = {
      label,
      kind: "blood",
      commonAncestorId: common.da === 0 || common.db === 0 ? null : common.id,
      chainA: chainUp(common.A, common.id),
      chainB: chainUp(common.B, common.id),
      generations: { a: common.da, b: common.db },
    };
  }

  /* married to each other — that outranks a blood tie, but mention both */
  const married = (idx.spouses.get(aId) ?? []).find((s) => s.id === bId);
  if (married) {
    const st = married.union.status;
    const base =
      st === "divorced" ? G(B, "ex-husband", "ex-wife", "former partner")
      : st === "partner" ? "partner"
      : G(B, "husband", "wife", "spouse");
    return {
      label: base,
      kind: "spouse",
      note: st === "widowed" ? "widowed" : null,
      alsoBlood: blood?.label ?? null,
      ...(blood ? { chainA: blood.chainA, chainB: blood.chainB, commonAncestorId: blood.commonAncestorId } : {}),
    };
  }

  if (blood) return blood;

  /* step-parent / step-child, from an explicit "step" link */
  const stepParent = (idx.parents.get(aId) ?? []).find((p) => p.relation === "step" && p.id === bId);
  if (stepParent) return { label: G(B, "stepfather", "stepmother", "step-parent"), kind: "step" };
  const stepChild = (idx.children.get(aId) ?? []).find((c) => c.relation === "step" && c.id === bId);
  if (stepChild) return { label: G(B, "stepson", "stepdaughter", "stepchild"), kind: "step" };

  /* in-laws: B married into A's family, or A married into B's */
  for (const s of idx.spouses.get(bId) ?? []) {
    const r = closestCommon(aId, s.id, idx);
    if (!r) continue;
    const viaPerson = people[s.id];
    const viaRel = bloodLabel(r.da, r.db, viaPerson, 0, 0, 0);
    return {
      label: inLawTerm(viaRel, B) ?? `${viaRel}'s ${G(B, "husband", "wife", "partner")}`,
      kind: "in-law",
      detail: `${nameB} is married to ${fullName(viaPerson)}, your ${viaRel}.`,
    };
  }
  for (const s of idx.spouses.get(aId) ?? []) {
    const r = closestCommon(s.id, bId, idx);
    if (!r) continue;
    const viaPerson = people[s.id];
    const viaRel = bloodLabel(r.da, r.db, B, 0, 0, 0);
    return {
      label: inLawTerm(viaRel, B) ?? `${G(viaPerson, "husband", "wife", "partner")}'s ${viaRel}`,
      kind: "in-law",
      detail: `${nameB} is the ${viaRel} of ${fullName(viaPerson)}, your ${G(viaPerson, "husband", "wife", "partner")}.`,
    };
  }

  /* step-siblings: a parent of one married a parent of the other */
  for (const p of lineage(idx, aId)) {
    for (const s of idx.spouses.get(p.id) ?? []) {
      const isAlsoParentOfA = lineage(idx, aId).some((x) => x.id === s.id);
      if (isAlsoParentOfA) continue;
      if (lineage(idx, bId).some((x) => x.id === s.id)) {
        return {
          label: G(B, "stepbrother", "stepsister", "step-sibling"),
          kind: "step",
          detail: `${fullName(people[p.id])} is married to ${fullName(people[s.id])}, ${nameB}'s parent.`,
        };
      }
    }
  }

  return { label: null, kind: "none" };
}

/* Readable sentence for the UI. */
export function describeRelationship(data, aId, bId, result) {
  const people = data.people ?? {};
  const nameA = fullName(people[aId] ?? {}), nameB = fullName(people[bId] ?? {});
  if (!result || result.kind === "none") {
    return `${nameB} isn't connected to ${nameA} anywhere in this tree.`;
  }
  if (result.kind === "self") return `That's the same person.`;
  return `${nameB} is ${nameA}'s ${result.label}.`;
}
