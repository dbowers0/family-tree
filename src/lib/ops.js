/* ================= Change operations =================
   Instead of saving the whole tree and overwriting whatever the server has,
   we send a list of small operations describing what actually changed. The
   server applies them to the current state inside a locked transaction, so
   two people editing at once merge cleanly unless they touched the same field.

   Every op names the thing it targets by id, never by position, which is why
   concurrent edits to different people never collide.

   Deletes carry the full removed object so the change-history view can offer
   a one-click restore without replaying anything.
==================================================== */

import { PERSON_KEYS, fullName } from "./model";

const UNION_KEYS = ["partners", "status", "marriageDate", "endDate"];
const eq = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/* ---------- Scrapbook (gallery = [{id, title, date, photos:[{id,url}]}]) ----------
   Albums and photos get their own ops: uploads hold long edit windows, so two
   people adding photos to the same person is likelier than it sounds. */
function diffGallery(personId, before = [], after = []) {
  const ops = [];
  const b = new Map(before.map((a) => [a.id, a]));
  const n = new Map(after.map((a) => [a.id, a]));

  for (const album of after) {
    const prev = b.get(album.id);
    if (!prev) { ops.push({ t: "person.album.add", id: personId, album }); continue; }

    const fields = {};
    if (prev.title !== album.title) fields.title = album.title ?? "";
    if (prev.date !== album.date) fields.date = album.date ?? "";
    if (Object.keys(fields).length) {
      ops.push({ t: "person.album.set", id: personId, albumId: album.id, fields });
    }

    const bp = new Map((prev.photos ?? []).map((p) => [p.id, p]));
    const np = new Map((album.photos ?? []).map((p) => [p.id, p]));
    for (const [pid, photo] of np) {
      if (!bp.has(pid)) ops.push({ t: "person.photo.add", id: personId, albumId: album.id, photo });
    }
    for (const pid of bp.keys()) {
      if (!np.has(pid)) ops.push({ t: "person.photo.del", id: personId, albumId: album.id, photoId: pid });
    }
  }

  for (const album of before) {
    if (!n.has(album.id)) ops.push({ t: "person.album.del", id: personId, albumId: album.id });
  }
  return ops;
}

/* ---------- Records (documents attached to a person) ----------
   Granular like the scrapbook: uploads are slow, so two people attaching
   records to the same person at once is a realistic collision. */
function diffRecords(personId, before = [], after = []) {
  const ops = [];
  const b = new Map(before.map((r) => [r.id, r]));
  const n = new Map(after.map((r) => [r.id, r]));

  for (const rec of after) {
    const prev = b.get(rec.id);
    if (!prev) { ops.push({ t: "person.record.add", id: personId, record: rec }); continue; }
    const fields = {};
    for (const k of ["title", "type", "date", "notes", "path", "fileName", "mime", "size"]) {
      if (!eq(prev[k], rec[k])) fields[k] = rec[k] ?? "";
    }
    if (Object.keys(fields).length) {
      ops.push({ t: "person.record.set", id: personId, recordId: rec.id, fields });
    }
  }
  for (const rec of before) {
    if (!n.has(rec.id)) ops.push({ t: "person.record.del", id: personId, recordId: rec.id });
  }
  return ops;
}

/* ---------- Custom timeline events ---------- */
function diffEvents(personId, before = [], after = []) {
  const ops = [];
  const b = new Map(before.map((e) => [e.id, e]));
  const n = new Map(after.map((e) => [e.id, e]));

  for (const ev of after) {
    const prev = b.get(ev.id);
    if (!prev) { ops.push({ t: "person.event.add", id: personId, event: ev }); continue; }
    const fields = {};
    for (const k of ["title", "type", "date", "place", "notes"]) {
      if (!eq(prev[k], ev[k])) fields[k] = ev[k] ?? "";
    }
    if (Object.keys(fields).length) {
      ops.push({ t: "person.event.set", id: personId, eventId: ev.id, fields });
    }
  }
  for (const ev of before) {
    if (!n.has(ev.id)) ops.push({ t: "person.event.del", id: personId, eventId: ev.id });
  }
  return ops;
}

/* ---------- Whole-tree diff ----------
   base/next are { name?, people, unions }. Name is handled separately by the
   caller (it is a column, not part of the jsonb blob). */
export function diffTree(base, next) {
  const adds = [], sets = [], unionAdds = [], unionSets = [], unionDels = [], personDels = [];

  const bp = base.people ?? {}, np = next.people ?? {};
  const bu = base.unions ?? [], nu = next.unions ?? [];

  /* people */
  for (const id of Object.keys(np)) {
    const before = bp[id], after = np[id];
    if (!before) { adds.push({ t: "person.add", id, person: after }); continue; }

    const fields = {};
    for (const k of PERSON_KEYS) {
      if (k === "gallery" || k === "records" || k === "events") continue; // handled granularly below
      if (!eq(before[k], after[k])) fields[k] = after[k] ?? "";
    }
    if (Object.keys(fields).length) sets.push({ t: "person.set", id, fields });
    sets.push(...diffGallery(id, before.gallery ?? [], after.gallery ?? []));
    sets.push(...diffRecords(id, before.records ?? [], after.records ?? []));
    sets.push(...diffEvents(id, before.events ?? [], after.events ?? []));
  }
  for (const id of Object.keys(bp)) {
    if (!np[id]) personDels.push({ t: "person.del", id, person: bp[id] });
  }

  /* unions */
  const bmap = new Map(bu.map((u) => [u.id, u]));
  const nmap = new Map(nu.map((u) => [u.id, u]));

  for (const union of nu) {
    const before = bmap.get(union.id);
    if (!before) { unionAdds.push({ t: "union.add", id: union.id, union }); continue; }

    const fields = {};
    for (const k of UNION_KEYS) if (!eq(before[k], union[k])) fields[k] = union[k];
    if (Object.keys(fields).length) unionSets.push({ t: "union.set", id: union.id, fields });

    const bc = new Map((before.children ?? []).map((c) => [c.personId, c]));
    const nc = new Map((union.children ?? []).map((c) => [c.personId, c]));
    for (const [pid, child] of nc) {
      if (!bc.has(pid)) {
        unionSets.push({ t: "union.child.add", id: union.id, personId: pid, relation: child.relation });
      } else if (bc.get(pid).relation !== child.relation) {
        unionSets.push({ t: "union.child.del", id: union.id, personId: pid });
        unionSets.push({ t: "union.child.add", id: union.id, personId: pid, relation: child.relation });
      }
    }
    for (const pid of bc.keys()) {
      if (!nc.has(pid)) unionSets.push({ t: "union.child.del", id: union.id, personId: pid });
    }
  }
  for (const union of bu) {
    if (!nmap.has(union.id)) unionDels.push({ t: "union.del", id: union.id, union });
  }

  /* Order matters: person.del strips the person out of every union server-side,
     so it has to run last or a stale union.set could put them back. */
  return [...adds, ...sets, ...unionAdds, ...unionSets, ...unionDels, ...personDels];
}

/* ---------- Human-readable summary (for the change-history view) ---------- */
export function describeOps(ops = [], people = {}) {
  const nameOf = (id, fallback) =>
    (people[id] && fullName(people[id])) || (fallback && fullName(fallback)) || "someone";

  const lines = [];
  const touched = new Set();

  for (const op of ops) {
    switch (op.t) {
      case "person.add":
        lines.push(`Added ${nameOf(op.id, op.person)}`); break;
      case "person.del":
        lines.push(`Removed ${nameOf(op.id, op.person)}`); break;
      case "person.set": {
        const key = `set:${op.id}`;
        if (touched.has(key)) break;
        touched.add(key);
        const fields = Object.keys(op.fields ?? {});
        lines.push(`Edited ${nameOf(op.id)}${fields.length <= 3 ? ` (${fields.join(", ")})` : ""}`);
        break;
      }
      case "person.event.add": lines.push(`Added "${op.event?.title || "an event"}" to ${nameOf(op.id)}'s timeline`); break;
      case "person.event.set": lines.push(`Updated a timeline event on ${nameOf(op.id)}`); break;
      case "person.event.del": lines.push(`Removed a timeline event from ${nameOf(op.id)}`); break;
      case "person.record.add": lines.push(`Attached "${op.record?.title || "a record"}" to ${nameOf(op.id)}`); break;
      case "person.record.set": lines.push(`Updated a record on ${nameOf(op.id)}`); break;
      case "person.record.del": lines.push(`Removed a record from ${nameOf(op.id)}`); break;
      case "person.album.add": lines.push(`Added an album to ${nameOf(op.id)}`); break;
      case "person.album.del": lines.push(`Deleted an album from ${nameOf(op.id)}`); break;
      case "person.photo.add": {
        const key = `photo:${op.id}`;
        if (touched.has(key)) break;
        touched.add(key);
        lines.push(`Added photos to ${nameOf(op.id)}`);
        break;
      }
      case "person.photo.del": lines.push(`Removed a photo from ${nameOf(op.id)}`); break;
      case "union.add": lines.push("Added a relationship"); break;
      case "union.del": lines.push("Removed a relationship"); break;
      case "union.set": lines.push("Updated a relationship"); break;
      case "union.child.add": lines.push(`Linked ${nameOf(op.personId)} as a child`); break;
      case "union.child.del": lines.push(`Unlinked ${nameOf(op.personId)} as a child`); break;
      case "tree.replace": lines.push(`Restored the tree to an earlier version`); break;
      default: break;
    }
  }
  return lines;
}
