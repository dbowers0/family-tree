/* ================= Cross-tree matching =================
   Finds people in *public* trees who look like people in yours, and proposes
   the relatives and facts they have that you don't.

   The hard part isn't finding name matches — it's not drowning you in them.
   "John Smith b. 1900" matches dozens of trees, and grafting a stranger's
   branch onto your family is worse than finding nothing.

   So a name match alone is never enough. We only surface a match when a
   NEIGHBOUR also matches — their father, spouse or child lining up with
   yours. Three coincidences at once is vanishingly unlikely, and that single
   rule is what separates a useful suggestion from a dangerous one.
==================================================== */

import { buildIndex } from "./relationship";
import { fullName } from "./model";

/* ---------- name normalisation ---------- */

const strip = (s) =>
  (s || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")  // drop accents
    .toLowerCase()
    .replace(/[^a-z\s-]/g, "")
    .trim();

/* Common nicknames, collapsed to one canonical form. Nowhere near complete,
   but covers the names that actually recur in English-language trees. */
const NICKNAMES = {
  bob: "robert", bobby: "robert", rob: "robert", robbie: "robert",
  bill: "william", billy: "william", will: "william", willie: "william",
  jim: "james", jimmy: "james", jamie: "james",
  jack: "john", johnny: "john", jon: "john",
  dick: "richard", rick: "richard", richie: "richard", rich: "richard",
  charlie: "charles", chuck: "charles",
  tom: "thomas", tommy: "thomas",
  ed: "edward", eddie: "edward", ted: "edward", teddy: "edward",
  joe: "joseph", joey: "joseph",
  mike: "michael", mickey: "michael",
  dave: "david", davey: "david",
  dan: "daniel", danny: "daniel",
  tony: "anthony",
  frank: "franklin", franky: "franklin",
  harry: "henry", hank: "henry",
  peggy: "margaret", maggie: "margaret", meg: "margaret", marge: "margaret",
  liz: "elizabeth", beth: "elizabeth", betty: "elizabeth", eliza: "elizabeth", lizzie: "elizabeth",
  kate: "katherine", kathy: "katherine", cathy: "katherine", katie: "katherine", catherine: "katherine",
  pat: "patricia", patty: "patricia", trish: "patricia",
  sue: "susan", susie: "susan", suzy: "susan",
  deb: "deborah", debbie: "deborah",
  barb: "barbara", barbie: "barbara",
  nancy: "ann", nan: "ann", anne: "ann", annie: "ann",
  sally: "sarah", sadie: "sarah",
  molly: "mary", polly: "mary", may: "mary",
  jenny: "jennifer", jen: "jennifer",
  becky: "rebecca", becca: "rebecca",
  chris: "christopher", kit: "christopher",
  steve: "stephen", steven: "stephen",
  tim: "timothy", ken: "kenneth", larry: "lawrence", jerry: "gerald",
  gus: "august", art: "arthur", al: "albert", alf: "alfred",
};

const canon = (name) => {
  const n = strip(name);
  return NICKNAMES[n] || n;
};

export const yearOf = (d) => {
  const y = parseInt((d || "").slice(0, 4), 10);
  return Number.isFinite(y) ? y : null;
};

/* Rough place comparison: "Macon, Georgia" vs "Macon GA" should count. */
const placeTokens = (s) =>
  new Set(strip(s).split(/[\s,]+/).filter((t) => t.length > 2));

const placeOverlap = (a, b) => {
  const A = placeTokens(a), B = placeTokens(b);
  if (!A.size || !B.size) return 0;
  let hits = 0;
  for (const t of A) if (B.has(t)) hits++;
  return hits / Math.min(A.size, B.size);
};

/* ---------- how alike are two people? ----------
   Returns 0–100, or null when they can't be the same person. */
export function personScore(a, b) {
  const aLast = canon(a.lastName), bLast = canon(b.lastName);
  const aFirst = canon(a.firstName), bFirst = canon(b.firstName);
  if (!aFirst && !aLast) return null;

  let score = 0;

  // surname
  if (aLast && bLast) {
    if (aLast === bLast) score += 30;
    else return null;                       // different surnames: not a match
  } else score += 5;                        // one side unknown — weak, not fatal

  // given name
  if (aFirst && bFirst) {
    if (aFirst === bFirst) score += 32;
    else if (aFirst[0] === bFirst[0] && (aFirst.length <= 2 || bFirst.length <= 2)) score += 10; // initial
    else return null;                       // genuinely different given names
  } else score += 5;

  // birth year — the strongest disqualifier
  const ay = yearOf(a.birthDate), by = yearOf(b.birthDate);
  if (ay && by) {
    const gap = Math.abs(ay - by);
    if (gap === 0) score += 26;
    else if (gap <= 1) score += 20;
    else if (gap <= 2) score += 12;
    else return null;                       // >2 years apart: different people
  } else score += 6;                        // undated — common on old records

  // birthplace corroborates but never disqualifies (spellings vary wildly)
  const ov = placeOverlap(a.birthPlace, b.birthPlace);
  if (ov >= 0.5) score += 14;
  else if (ov > 0) score += 7;

  return Math.min(100, score);
}

export const ANCHOR_MIN = 55;   // plausible same-person
export const CORROB_MIN = 55;   // a neighbour must clear this too

/* Deciding "I already have this person" needs a higher bar than corroborating
   a neighbour, because it is asked of the WHOLE tree. At 55 a shared first and
   last name alone clears it (30 + 32), so in a tree full of Bowerses every
   suggested Bowers looked like a duplicate of somebody and got silently
   dropped. 72 means the name must be backed by something — a birth year within
   two years, or an overlapping birthplace — before we call it the same person.
   Name reuse across generations is the norm in families, not the exception. */
export const DUPE_MIN = 72;

/* ---------- neighbours ---------- */

function neighbours(idx, people, pid) {
  const out = { parents: [], spouses: [], children: [], siblings: [] };
  for (const p of idx.parents.get(pid) ?? []) if (people[p.id]) out.parents.push(people[p.id]);
  for (const s of idx.spouses.get(pid) ?? []) if (people[s.id]) out.spouses.push(people[s.id]);
  for (const c of idx.children.get(pid) ?? []) if (people[c.id]) out.children.push(people[c.id]);
  // siblings: other children of the same parent union
  const seen = new Set([pid]);
  for (const p of idx.parents.get(pid) ?? []) {
    for (const c of idx.children.get(p.id) ?? []) {
      if (!seen.has(c.id) && people[c.id]) { seen.add(c.id); out.siblings.push(people[c.id]); }
    }
  }
  return out;
}

/* Do any of my neighbours line up with any of theirs? That agreement is the
   whole basis for trusting the match. */
function corroborations(mineN, theirsN) {
  const hits = [];
  for (const rel of ["parents", "spouses", "children", "siblings"]) {
    for (const m of mineN[rel]) {
      for (const t of theirsN[rel]) {
        const s = personScore(m, t);
        if (s !== null && s >= CORROB_MIN) {
          hits.push({ relation: rel, mine: m, theirs: t, score: s });
          break;
        }
      }
    }
  }
  return hits;
}

/* Neighbour buckets are plural; a suggestion names one relative, so it's
   singular. Spelled out rather than derived, because stripping a trailing "s"
   silently leaves "children" as "children" — English has irregular plurals and
   the consumer was matching on "child". That mismatch fell through every
   branch of the apply step and dropped unlinked people into the tree. */
const REL_SINGULAR = { parents: "parent", spouses: "spouse", children: "child", siblings: "sibling" };

/* Fields worth copying across. Prose (bio, notes) is deliberately excluded —
   it's someone else's writing about your relative. */
const FILLABLE = ["middleName", "birthDate", "birthPlace", "deathDate", "burialPlace", "occupation"];

/* ---------- main ----------
   myTree / theirTree are both { people, unions }. theirTree must already be
   the redacted public copy — this never sees private fields. */
export function findSuggestions(myTree, theirTree, { treeId, treeName } = {}, stats = null) {
  const myIdx = buildIndex(myTree);
  const theirIdx = buildIndex(theirTree);
  const myPeople = myTree.people ?? {};
  const theirPeople = theirTree.people ?? {};
  const out = [];
  const bump = (k) => { if (stats) stats[k] = (stats[k] ?? 0) + 1; };

  const myAll = Object.values(myPeople);

  /* "Do I already have this person?" is asked two ways, because being wrong is
     costly in both directions: too loose and real discoveries are silenced,
     too strict and we propose a second copy of someone already in the tree.

       - strong evidence, anywhere in the tree: the name agrees AND a date or
         place backs it up (DUPE_MIN);
       - weaker evidence, but local: the name agrees with one of THIS anchor's
         own relatives. That is the case that actually recurs, since the same
         person is reachable by several routes — a mother is also a father's
         wife — and it is safe precisely because it is scoped to the anchor. */
  const alreadyMine = (cand, mineN) => {
    if (myAll.some((m) => { const sc = personScore(m, cand); return sc !== null && sc >= DUPE_MIN; })) return true;
    for (const rel of ["parents", "spouses", "children", "siblings"]) {
      for (const m of mineN[rel]) {
        const sc = personScore(m, cand);
        if (sc !== null && sc >= CORROB_MIN) return true;
      }
    }
    return false;
  };

  for (const [myId, mine] of Object.entries(myPeople)) {
    let best = null;
    for (const [theirId, theirs] of Object.entries(theirPeople)) {
      const s = personScore(mine, theirs);
      if (s === null || s < ANCHOR_MIN) continue;
      if (!best || s > best.score) best = { theirId, theirs, score: s };
    }
    if (!best) continue;
    bump("nameMatches");

    const mineN = neighbours(myIdx, myPeople, myId);
    const theirsN = neighbours(theirIdx, theirPeople, best.theirId);
    const corrob = corroborations(mineN, theirsN);
    if (corrob.length === 0) { bump("uncorroborated"); continue; }  // never shown
    bump("anchors");

    /* For duplicate checking, widen the anchor's neighbourhood to the whole
       household: their spouses' children count as "already here" too. A child
       attached through the other parent's union — common when one parent has
       remarried — is invisible from this anchor's own children list, and that
       gap produced cards proposing a second copy of a child the family
       already had. */
    const spouseKids = mineN.spouses.flatMap(
      (sp) => (myIdx.children.get(sp.id) ?? []).map((c) => myPeople[c.id]).filter(Boolean));
    const household = { ...mineN, children: [...mineN.children, ...spouseKids] };

    const base = {
      anchorId: myId,
      anchorName: fullName(mine),
      sourceTreeId: treeId,
      sourceTreeName: treeName,
      sourcePersonId: best.theirId,
      confidence: Math.min(100, best.score + corrob.length * 10),
      corroborations: corrob.map((c) => `${REL_SINGULAR[c.relation]} ${fullName(c.mine)}`),
    };

    // 1) relatives they have that I don't
    for (const rel of ["parents", "spouses", "children", "siblings"]) {
      /* Only suggest what the tree can actually hold. A person gets two parent
         slots; offering a third produced a card that could never attach, so
         accepting it dropped a floating node into the tree. */
      if (rel === "parents" && mineN.parents.length >= 2) { bump("parentSlotsFull"); continue; }
      // a sibling needs somewhere to hang — the shared parents must exist first
      if (rel === "siblings" && mineN.parents.length === 0) { bump("siblingNoParents"); continue; }

      for (const t of theirsN[rel]) {
        if (alreadyMine(t, household)) { bump("alreadyMine"); continue; }

        /* A child belongs to a specific couple, not just to the anchor. Their
           tree knows which union the child hangs from; find my union whose
           other partner matches that co-parent, so accepting attaches the
           child to the right marriage instead of whichever union of the
           anchor happens to be listed first. */
        let targetUnionId = null;
        if (rel === "children") {
          const theirU = (theirTree.unions ?? []).find(
            (u) => u.partners.includes(best.theirId) && (u.children ?? []).some((c) => c.personId === t.id));
          const coParents = (theirU?.partners ?? [])
            .filter((p) => p !== best.theirId).map((p) => theirPeople[p]).filter(Boolean);
          for (const mu of (myTree.unions ?? []).filter((u) => u.partners.includes(myId))) {
            const others = mu.partners.filter((p) => p !== myId).map((p) => myPeople[p]).filter(Boolean);
            const match = coParents.length === 0
              ? others.length === 0                      // single parent on both sides
              : coParents.some((cp) => others.some((o) => {
                  const s = personScore(o, cp); return s !== null && s >= CORROB_MIN;
                }));
            if (match) { targetUnionId = mu.id; break; }
          }
        }

        out.push({
          ...base,
          kind: "relative",
          relation: REL_SINGULAR[rel],          // parent | spouse | child | sibling
          targetUnionId,
          subjectPersonId: t.id,
          person: t,
        });
      }
    }

    // 2) facts they have that I'm missing — never overwrites anything
    const fields = {};
    for (const k of FILLABLE) {
      const mineVal = (mine[k] || "").trim();
      const theirVal = (best.theirs[k] || "").trim();
      if (!mineVal && theirVal) fields[k] = theirVal;
    }
    if (Object.keys(fields).length) {
      out.push({ ...base, kind: "field", subjectPersonId: best.theirId, fields });
    }
  }

  return dedupeSuggestions(out);
}

/* ---------- dedupe ----------
   The same person surfaces repeatedly: reachable from two anchors within one
   tree (a mother is also a father's wife), and again from every public tree
   that happens to contain them. Collapse to one card each, keeping whichever
   version we're most confident about.

   Field suggestions collapse per person too. We keep the single best source
   rather than merging fields from several trees, so the card's attribution
   stays truthful — trees disagree, and "this came from X" should mean it. */
export function dedupeSuggestions(list) {
  const byConfidence = [...list].sort((a, b) => b.confidence - a.confidence);
  const relatives = [];
  const fieldsByAnchor = new Map();

  for (const s of byConfidence) {
    if (s.kind === "field") {
      if (!fieldsByAnchor.has(s.anchorId)) fieldsByAnchor.set(s.anchorId, s);
      continue;
    }
    const dup = relatives.find((k) => {
      if (k.sourceTreeId === s.sourceTreeId && k.subjectPersonId === s.subjectPersonId) return true;
      const sc = personScore(k.person, s.person);   // same human, different tree
      return sc !== null && sc >= CORROB_MIN;
    });
    if (dup) {
      // remember the other ways in, so a later "link instead" step can use them
      (dup.alsoVia ??= []).push({ relation: s.relation, anchorId: s.anchorId, anchorName: s.anchorName });
      continue;
    }
    relatives.push(s);
  }

  return [...relatives, ...fieldsByAnchor.values()].sort((a, b) => b.confidence - a.confidence);
}
