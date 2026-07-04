# Family Tree

A collaborative family tree app: Workday-style org chart, person profile pages with photos and bios, multiple spouses / half-siblings / adopted children handled correctly, and shareable links with viewer/editor roles.

Stack: React + Vite + Tailwind on the frontend, Supabase for auth, database, and photo storage. Deploys free on Vercel.

## 1. Set up Supabase (~10 minutes)

1. Create a free account at [supabase.com](https://supabase.com) and create a new project. Choose any strong database password (you won't need it day-to-day).
2. In the dashboard, open **SQL Editor**, paste the entire contents of `supabase/schema.sql`, and click **Run**. This creates the `trees` and `tree_shares` tables, all row-level-security policies, and the public `photos` storage bucket.
3. Open **Project Settings → API** and copy two values:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - **anon public** key

Email magic-link sign-in works out of the box — no extra auth configuration needed. (Supabase's built-in email service is fine for family-scale use; for higher volume, plug in a custom SMTP provider under **Authentication → Emails**.)

## 2. Run locally

```bash
cp .env.example .env       # then paste in your URL and anon key
npm install
npm run dev
```

Open http://localhost:5173, enter your email, and click the magic link that arrives.

## 3. Deploy to Vercel

1. Push this folder to a GitHub repo.
2. At [vercel.com](https://vercel.com), click **New Project** → import the repo. Vercel auto-detects Vite; the defaults are correct.
3. Under **Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the same values as your `.env`.
4. Deploy. You'll get a URL like `https://your-tree.vercel.app`.
5. Back in Supabase, go to **Authentication → URL Configuration** and set **Site URL** to your Vercel URL (and add it to **Redirect URLs**). This makes magic-link emails redirect to production instead of localhost.

## 4. Sharing trees

Open a tree → **Share** → add someone's email as *viewer* or *editor* → send them the link (Copy link button). They sign in with that same email and the tree appears on their home screen too. Access is enforced server-side by Postgres row-level security, not just hidden in the UI.

## Data model

Each tree is one row in `trees` with a `data` jsonb column:

```json
{
  "people": { "<id>": { "firstName": "...", "photo": "https://…", "bio": "...", ... } },
  "unions": [
    { "id": "...", "partners": ["<id>", "<id>"], "status": "married",
      "marriageDate": "1968-08-30", "children": [{ "personId": "<id>", "relation": "adopted" }] }
  ]
}
```

Unions (partnerships) are first-class: a person in multiple unions = multiple spouses; children belong to a union, which is what makes half-siblings, single parents, and adopted/step children work. Photos live in Supabase Storage; only URLs are stored in the JSON.

Edits autosave (debounced ~1s, last-write-wins). Export/Import JSON is available as a backup path.

## Roadmap ideas

- Live multi-user editing via Supabase Realtime (subscribe to the tree row, merge on change)
- Promote the jsonb blob into `people` / `unions` tables when you need cross-tree search or "how are X and Y related?" queries
- Public read-only share links (signed tokens) for people without accounts
- Delete storage photos when a person is removed (currently orphaned files just sit in the bucket)
