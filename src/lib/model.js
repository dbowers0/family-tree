/* ================= Data model =================
   Person: { id, firstName, middleName, lastName, gender, birthDate, birthPlace,
             deathDate, causeOfDeath, occupation, notes, bio, photo }
   Union:  { id, partners: [personId, personId?], status, marriageDate,
             endDate, children: [{ personId, relation }] }
   Tree data (jsonb column): { people: {id: Person}, unions: [Union] }
================================================= */

export const uid = () => Math.random().toString(36).slice(2, 10);

// Per-person scrapbook photo cap. Keeps worst-case storage well inside the
// Supabase free tier (~250 KB per 1200px photo). Raise after upgrading storage.
export const MAX_SCRAPBOOK_PHOTOS = 30;

export const PERSON_KEYS = ["firstName", "middleName", "lastName", "gender", "birthDate", "birthPlace", "deathDate", "causeOfDeath", "burialPlace", "occupation", "notes", "bio", "photo", "gallery", "socials", "records", "events"];

/* Custom life events for the timeline: graduated, moved, enlisted, opened the
   shop. Auto events (birth, marriages, children) come from data we already
   have; these cover everything the tree doesn't track. */
export const EVENT_TYPES = [
  { key: "education", label: "Education" },
  { key: "move", label: "Moved" },
  { key: "career", label: "Career" },
  { key: "military", label: "Military" },
  { key: "achievement", label: "Achievement" },
  { key: "travel", label: "Travel" },
  { key: "other", label: "Other" },
];

/* Documents and records attached to a person: certificates, census pages,
   service records, newspaper clippings. Stored in a private bucket and served
   through short-lived signed URLs, since these often carry sensitive detail. */
export const MAX_RECORDS = 25;
export const MAX_RECORD_MB = 10;
export const RECORD_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

export const RECORD_TYPES = [
  { key: "birth", label: "Birth" },
  { key: "marriage", label: "Marriage" },
  { key: "census", label: "Census" },
  { key: "military", label: "Military" },
  { key: "immigration", label: "Immigration" },
  { key: "education", label: "Education" },
  { key: "employment", label: "Employment" },
  { key: "property", label: "Property" },
  { key: "newspaper", label: "Newspaper" },
  { key: "legal", label: "Legal" },
  { key: "other", label: "Other" },
];

export const recordTypeLabel = (k) => RECORD_TYPES.find((t) => t.key === k)?.label ?? "Other";

export const SOCIAL_PLATFORMS = [
  { key: "instagram", label: "Instagram", base: "https://instagram.com/" },
  { key: "facebook", label: "Facebook", base: "https://facebook.com/" },
];

/* Accepts a handle ("@darius" / "darius") or a full URL; returns a safe https link */
export const socialUrl = (key, value) => {
  const v = (value || "").trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;
  const p = SOCIAL_PLATFORMS.find((s) => s.key === key);
  return (p?.base || "https://") + v.replace(/^@/, "");
};

export const newPerson = (f = {}) => {
  const p = { id: uid(), firstName: "", middleName: "", lastName: "", gender: "female", birthDate: "", birthPlace: "", deathDate: "", causeOfDeath: "", burialPlace: "", occupation: "", notes: "", bio: "", photo: "", gallery: [], socials: {}, records: [], events: [] };
  PERSON_KEYS.forEach((k) => { if (f[k] !== undefined) p[k] = f[k]; });
  return p;
};

export const emptyTreeData = () => ({ people: {}, unions: [] });

export const buildSampleTreeData = () => {
  const p = {};
  const add = (f) => { const x = newPerson(f); p[x.id] = x; return x.id; };
  const richard = add({ firstName: "Richard", lastName: "Whitfield", gender: "male", birthDate: "1928-03-14", deathDate: "2001-11-02", birthPlace: "Boston, MA", occupation: "Railroad engineer", causeOfDeath: "Heart failure", bio: "Richard spent forty years with the New England Central Railroad, starting as a fireman at nineteen and retiring as chief engineer of the Boston division. Widowed young, he raised two children alone before remarrying in 1968. Family legend says he never once missed a Sunday dinner." });
  const eleanor = add({ firstName: "Eleanor", lastName: "Whitfield", gender: "female", birthDate: "1931-06-20", deathDate: "1965-04-11", birthPlace: "Providence, RI", occupation: "Schoolteacher", causeOfDeath: "Illness" });
  const dorothy = add({ firstName: "Dorothy", lastName: "Whitfield", gender: "female", birthDate: "1940-09-02", birthPlace: "Hartford, CT", occupation: "Librarian" });
  const james = add({ firstName: "James", lastName: "Whitfield", gender: "male", birthDate: "1953-01-30", occupation: "Architect" });
  const margaret = add({ firstName: "Margaret", lastName: "Cole", gender: "female", birthDate: "1956-07-12", occupation: "Nurse" });
  const susan = add({ firstName: "Susan", lastName: "Whitfield", gender: "female", birthDate: "1970-02-18", occupation: "Journalist" });
  const david = add({ firstName: "David", lastName: "Whitfield", gender: "male", birthDate: "1972-10-05", occupation: "Chef" });
  const patricia = add({ firstName: "Patricia", lastName: "Whitfield", gender: "female", birthDate: "1955-12-01", occupation: "Accountant" });
  const michael = add({ firstName: "Michael", lastName: "Whitfield", gender: "male", birthDate: "1980-05-22", occupation: "Software engineer" });
  const sarah = add({ firstName: "Sarah", lastName: "Whitfield", gender: "female", birthDate: "1983-08-09", occupation: "Veterinarian" });
  const unions = [
    { id: uid(), partners: [richard, eleanor], status: "widowed", marriageDate: "1951-05-19", endDate: "1965-04-11",
      children: [{ personId: james, relation: "biological" }, { personId: margaret, relation: "biological" }] },
    { id: uid(), partners: [richard, dorothy], status: "married", marriageDate: "1968-08-30", endDate: "",
      children: [{ personId: susan, relation: "biological" }, { personId: david, relation: "adopted" }] },
    { id: uid(), partners: [james, patricia], status: "married", marriageDate: "1978-06-10", endDate: "",
      children: [{ personId: michael, relation: "biological" }, { personId: sarah, relation: "biological" }] },
  ];
  return { people: p, unions };
};

/* ================= Display helpers ================= */

/* Everyday name — first + last. Used on cards, chips and search results,
   where a middle name is noise. */
export const fullName = (p) => `${p.firstName} ${p.lastName}`.trim() || "Unnamed";

/* Full legal-style name including any middle name. Used on the profile
   header, where the complete name is the point. */
export const formalName = (p) =>
  [p.firstName, p.middleName, p.lastName].map((x) => (x || "").trim()).filter(Boolean).join(" ") || "Unnamed";
export const yr = (d) => (d ? d.slice(0, 4) : "");
export const lifespan = (p) => {
  const b = yr(p.birthDate), d = yr(p.deathDate);
  if (!b && !d) return "";
  return d ? `${b || "?"} – ${d}` : `b. ${b}`;
};
export const initials = (p) => ((p.firstName[0] || "") + (p.lastName[0] || "")).toUpperCase() || "?";
export const avatarColor = (g) => (g === "male" ? "bg-blue-500" : g === "female" ? "bg-rose-400" : "bg-violet-500");

export const countDescendants = (data, pid, seen = new Set()) => {
  if (seen.has(pid)) return 0;
  seen.add(pid);
  let n = 0;
  data.unions.filter((u) => u.partners.includes(pid)).forEach((u) =>
    u.children.forEach((c) => { if (!seen.has(c.personId)) { n += 1 + countDescendants(data, c.personId, seen); } }));
  return n;
};

export const relBadge = { adopted: "Adopted", step: "Step" };
export const statusLabel = { married: "Married", partner: "Partners", divorced: "Divorced", widowed: "Widowed" };

export const blankPersonForm = () => ({ firstName: "", middleName: "", lastName: "", gender: "female", birthDate: "", relation: "biological", status: "married", marriageDate: "" });

/* Downscale an image File to a JPEG Blob (max 400px on the long edge) */
export const downscalePhoto = (file, max = 400) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = reject;
    r.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const c = document.createElement("canvas");
        const s = Math.min(1, max / Math.max(img.width, img.height));
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not process image"))), "image/jpeg", 0.85);
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
