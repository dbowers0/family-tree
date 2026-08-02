import { useState, useMemo, useRef } from "react";
import {
  Baby, Heart, HeartOff, Users, GraduationCap, MapPin, Briefcase, Shield,
  Award, Plane, Star, FileText, Image as ImageIcon, Plus, Pencil, Trash2, Flower2,
} from "lucide-react";
import { uid, fullName, yr, EVENT_TYPES } from "../lib/model";
import { Field, TInput, TSelect } from "./ui";

const EVENT_ICONS = {
  birth: Baby, marriage: Heart, divorce: HeartOff, child: Users, passing: Flower2,
  education: GraduationCap, move: MapPin, career: Briefcase, military: Shield,
  achievement: Award, travel: Plane, record: FileText, album: ImageIcon, other: Star,
};

const TONE = {
  birth: "bg-emerald-100 text-emerald-700", marriage: "bg-rose-100 text-rose-600",
  divorce: "bg-gray-100 text-gray-500", child: "bg-sky-100 text-sky-600",
  passing: "bg-gray-100 text-gray-500", record: "bg-red-50 text-red-500",
  album: "bg-violet-100 text-violet-600",
};

const dateLabel = (d) => {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  if (!m) return y;
  const dt = new Date(+y, +m - 1, +(day || 1));
  return day
    ? dt.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : dt.toLocaleDateString(undefined, { year: "numeric", month: "short" });
};

const blankEvent = () => ({ id: uid(), title: "", type: "other", date: "", place: "", notes: "" });

export default function TimelineSection({ person, tree, canEdit, updatePerson, onSelect, onOpenAlbum }) {
  const [editing, setEditing] = useState(null); // event object being edited (new or existing)
  const formRef = useRef(null);

  const entries = useMemo(() => {
    const out = [];
    const pid = person.id;

    if (person.birthDate) {
      out.push({ kind: "birth", date: person.birthDate, title: "Born",
        detail: person.birthPlace || "" });
    }

    for (const u of tree.unions ?? []) {
      if (u.partners.includes(pid)) {
        const other = u.partners.find((q) => q !== pid);
        const otherName = other && tree.people[other] ? fullName(tree.people[other]) : null;
        if (u.marriageDate) {
          out.push({ kind: "marriage", date: u.marriageDate,
            title: otherName ? `Married ${otherName}` : "Married",
            personId: other });
        }
        if (u.status === "divorced" && u.endDate) {
          out.push({ kind: "divorce", date: u.endDate,
            title: otherName ? `Divorced from ${otherName}` : "Divorced",
            personId: other });
        }
        for (const c of u.children ?? []) {
          const kid = tree.people[c.personId];
          if (kid?.birthDate) {
            out.push({ kind: "child", date: kid.birthDate,
              title: `${fullName(kid)} born`, personId: c.personId });
          }
        }
      }
    }

    for (const ev of person.events ?? []) {
      if (!ev.date) continue;
      out.push({ kind: ev.type || "other", date: ev.date, title: ev.title || "Event",
        detail: [ev.place, ev.notes].filter(Boolean).join(" — "), custom: ev });
    }

    for (const rec of person.records ?? []) {
      if (rec.date) out.push({ kind: "record", date: rec.date, title: rec.title || "Record", detail: "Document" });
    }
    for (const al of person.gallery ?? []) {
      if (al.date) out.push({ kind: "album", date: al.date, title: al.title || "Album",
        detail: `${(al.photos ?? []).length} photo${(al.photos ?? []).length === 1 ? "" : "s"}`, albumId: al.id });
    }

    if (person.deathDate) {
      out.push({ kind: "passing", date: person.deathDate, title: "Passed away",
        detail: person.burialPlace || "" });
    }

    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }, [person, tree]);

  const undated = (person.events ?? []).filter((e) => !e.date);

  const saveEvent = () => {
    const ev = formRef.current;
    if (!ev.title.trim()) return;
    const existing = (person.events ?? []).some((e) => e.id === ev.id);
    updatePerson(person.id, {
      events: existing
        ? (person.events ?? []).map((e) => (e.id === ev.id ? ev : e))
        : [...(person.events ?? []), ev],
    });
    setEditing(null);
  };

  const removeEvent = (ev) => {
    if (!window.confirm(`Remove "${ev.title}" from the timeline?`)) return;
    updatePerson(person.id, { events: (person.events ?? []).filter((e) => e.id !== ev.id) });
  };

  const age = (d) => {
    if (!person.birthDate || !d) return null;
    const a = Math.floor((new Date(d) - new Date(person.birthDate)) / 31557600000);
    return a > 0 && a < 130 ? a : null;
  };

  const EventForm = ({ initial }) => {
    // uncontrolled via ref so typing doesn't re-render the whole timeline
    if (!formRef.current || formRef.current.id !== initial.id) formRef.current = { ...initial };
    const ev = formRef.current;
    return (
      <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 my-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
          <Field label="What happened">
            <TInput defaultValue={ev.title} autoFocus onChange={(e) => (ev.title = e.target.value)} placeholder="Graduated from Howard" />
          </Field>
          <Field label="Type">
            <TSelect defaultValue={ev.type} onChange={(e) => (ev.type = e.target.value)}>
              {EVENT_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </TSelect>
          </Field>
          <Field label="Date">
            <TInput type="date" defaultValue={ev.date} onChange={(e) => (ev.date = e.target.value)} />
          </Field>
          <Field label="Place (optional)">
            <TInput defaultValue={ev.place} onChange={(e) => (ev.place = e.target.value)} placeholder="Washington, D.C." />
          </Field>
        </div>
        <Field label="Notes (optional)">
          <TInput defaultValue={ev.notes} onChange={(e) => (ev.notes = e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <button onClick={() => setEditing(null)} className="px-3 py-1 text-xs border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
          <button onClick={saveEvent} className="px-3 py-1 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-700">Save</button>
        </div>
      </div>
    );
  };

  return (
    <>
      {entries.length === 0 && undated.length === 0 && !editing ? (
        <p className="text-sm text-gray-500">
          {canEdit
            ? "Nothing here yet — dates you add (birth, marriages, albums, records) appear automatically, or add a moment below."
            : "No dated events yet."}
        </p>
      ) : (
        <div className="relative">
          <div className="absolute left-[15px] top-1 bottom-1 w-px bg-gray-200" />
          {entries.map((en, i) => {
            const Icon = EVENT_ICONS[en.kind] ?? Star;
            const a = en.kind === "birth" ? null : age(en.date);
            return (
              <div key={i} className="relative flex gap-3 pb-4 last:pb-0">
                <div className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${TONE[en.kind] ?? "bg-amber-100 text-amber-600"}`}>
                  <Icon size={15} />
                </div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-xs font-medium text-gray-500 tabular-nums">{dateLabel(en.date)}</span>
                    {a !== null && <span className="text-[11px] text-gray-500">age {a}</span>}
                  </div>
                  <div className="text-sm text-gray-800 leading-snug">
                    {en.personId && tree.people[en.personId] ? (
                      <button onClick={() => onSelect(en.personId)} className="hover:text-blue-600 hover:underline text-left">{en.title}</button>
                    ) : en.albumId ? (
                      <button onClick={() => onOpenAlbum(en.albumId)} className="hover:text-blue-600 hover:underline text-left">{en.title}</button>
                    ) : en.title}
                  </div>
                  {en.detail && <div className="text-xs text-gray-500 mt-0.5">{en.detail}</div>}
                  {en.custom && canEdit && (
                    <div className="flex gap-2 mt-0.5">
                      <button onClick={() => setEditing({ ...en.custom })} className="text-xs text-gray-500 hover:text-blue-600 flex items-center gap-1 px-1.5 py-1.5 -ml-1.5 rounded"><Pencil size={10} /> edit</button>
                      <button onClick={() => removeEvent(en.custom)} className="text-xs text-gray-500 hover:text-red-500 flex items-center gap-1 px-1.5 py-1.5 rounded"><Trash2 size={10} /> remove</button>
                    </div>
                  )}
                  {editing && en.custom && editing.id === en.custom.id && <EventForm initial={editing} />}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {undated.length > 0 && (
        <div className="mt-3 pt-3 border-t border-gray-100">
          <p className="text-xs text-gray-500 mb-1.5">No date yet</p>
          {undated.map((ev) => (
            <div key={ev.id} className="flex items-center gap-2 py-1">
              <Star size={13} className="text-gray-300 flex-shrink-0" />
              <span className="text-sm text-gray-700 flex-1 truncate">{ev.title}</span>
              {canEdit && (
                <>
                  <button aria-label="Edit event" onClick={() => setEditing({ ...ev })} className="p-2 text-gray-500 hover:text-blue-600"><Pencil size={13} /></button>
                  <button aria-label="Remove event" onClick={() => removeEvent(ev)} className="p-2 text-gray-500 hover:text-red-500"><Trash2 size={13} /></button>
                </>
              )}
              {editing && editing.id === ev.id && <EventForm initial={editing} />}
            </div>
          ))}
        </div>
      )}

      {canEdit && (editing && !(person.events ?? []).some((e) => e.id === editing.id)
        ? <EventForm initial={editing} />
        : !editing && (
          <button onClick={() => setEditing(blankEvent())}
            className="mt-3 flex items-center gap-1.5 text-xs text-blue-600 hover:underline">
            <Plus size={13} /> Add a moment
          </button>
        ))}
    </>
  );
}
