// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const db = new PGlite();
const uid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const tables = ["bid_participations", "career_entries", "overlap_financial_documents", "performance_records", "personal_careers", "personal_performances", "personal_profiles", "pq_calc_projects", "pq_dev_records", "pq_educations", "pq_folders", "pq_forms", "pq_score_criteria", "similar_services", "technician_overlaps", "technicians"];
async function caller(n: number) {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: uid(n), role: "authenticated" })]);
  await db.exec("SET ROLE authenticated");
}
beforeAll(async () => {
  await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TYPE public.app_role AS ENUM ('admin','user');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$;
    GRANT USAGE ON SCHEMA auth,storage TO authenticated;
    CREATE TABLE profiles(id uuid PRIMARY KEY,display_name text,company text,approved boolean);
    CREATE TABLE user_roles(user_id uuid,role app_role,UNIQUE(user_id,role));
    CREATE TABLE temp_accounts(user_id uuid,expires_at timestamptz);
    CREATE TABLE auth.users(id uuid,email text,raw_user_meta_data jsonb);
    CREATE TABLE storage.objects(id integer PRIMARY KEY,bucket_id text,owner_id text);
    GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "career pdfs insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='career-pdfs');
    CREATE POLICY "career pdfs read" ON storage.objects FOR SELECT TO authenticated USING(bucket_id='career-pdfs');`);
  for (const table of tables) await db.exec(`CREATE TABLE ${table}(id integer PRIMARY KEY,created_by uuid,user_id uuid);
    GRANT SELECT,INSERT,UPDATE,DELETE ON ${table} TO authenticated;
    ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
    CREATE POLICY owner ON ${table} FOR ALL TO authenticated USING(created_by=auth.uid()) WITH CHECK(created_by=auth.uid());`);
  await db.exec(readFileSync("drizzle/migrations/0010_secure_selected_account_and_career_access.sql", "utf8"));
  await db.exec("CREATE TRIGGER signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user()");
  // The reserved address is also the first signup in this isolated database.
  await db.query("INSERT INTO auth.users VALUES($1,$2,'{}')", [uid(5), "dlfghk2610@naver.com"]);
  for (let n = 1; n <= 4; n++) {
    await db.query("INSERT INTO profiles(id,approved) VALUES($1,$2)", [uid(n), n !== 2]);
    await db.query("INSERT INTO user_roles VALUES($1,$2)", [uid(n), n === 4 ? "admin" : "user"]);
    for (const table of tables) await db.query(`INSERT INTO ${table} VALUES($1,$2,$2)`, [n, uid(n)]);
  }
  await db.query("INSERT INTO temp_accounts VALUES($1,now()-interval '1 minute')", [uid(3)]);
  await db.query("INSERT INTO storage.objects VALUES(1,'career-pdfs',$1),(2,'career-pdfs',$2)", [uid(1), uid(2)]);
}, 30_000);
afterAll(async () => { await db.close(); });

describe("database authorization rules", () => {
  it("never approves or promotes the designated email or the first signup", async () => {
    await db.exec("RESET ROLE");
    for (const [n, email] of [[5,"dlfghk2610@naver.com"],[6,"ordinary@example.invalid"]] as const) {
      if (n !== 5) await db.query("INSERT INTO auth.users VALUES($1,$2,'{}')", [uid(n),email]);
      expect((await db.query("SELECT approved FROM profiles WHERE id=$1",[uid(n)])).rows).toEqual([{ approved: false }]);
      expect((await db.query("SELECT role FROM user_roles WHERE user_id=$1",[uid(n)])).rows).toEqual([{ role: "user" }]);
    }
  });
  it("does not reveal another person's administrator role to a regular account", async () => {
    await caller(1);
    expect((await db.query("SELECT has_role($1,'admin') AS allowed",[uid(4)])).rows).toEqual([{ allowed: false }]);
    expect((await db.query("SELECT has_role($1,'user') AS allowed",[uid(1)])).rows).toEqual([{ allowed: true }]);
    await caller(4);
    expect((await db.query("SELECT has_role($1,'admin') AS allowed",[uid(4)])).rows).toEqual([{ allowed: true }]);
    expect((await db.query("SELECT has_role($1,'user') AS allowed",[uid(1)])).rows).toEqual([{ allowed: true }]);
  });
  it.each([2,3])("blocks all business reads and writes for revoked/expired account %i", async (n) => {
    await caller(n);
    expect((await db.query("SELECT is_account_active() AS active")).rows).toEqual([{ active: false }]);
    for (const table of tables) {
      expect((await db.query(`SELECT * FROM ${table}`)).rows).toEqual([]);
      expect((await db.query(`UPDATE ${table} SET id=100 WHERE id=$1 RETURNING id`,[n])).rows).toEqual([]);
      expect((await db.query(`DELETE FROM ${table} WHERE id=$1 RETURNING id`,[n])).rows).toEqual([]);
      await expect(db.query(`INSERT INTO ${table} VALUES(100,$1,$1)`,[uid(n)])).rejects.toThrow(/row-level security/);
    }
  });
  it("preserves normal access for approved unexpired accounts", async () => {
    await caller(1);
    expect((await db.query("SELECT is_account_active() AS active")).rows).toEqual([{ active: true }]);
    expect((await db.query("SELECT id FROM bid_participations")).rows).toEqual([{ id: 1 }]);
    await db.query("INSERT INTO pq_calc_projects VALUES(100,$1,$1)",[uid(1)]);
    expect((await db.query("DELETE FROM pq_calc_projects WHERE id=100 RETURNING id")).rows).toEqual([{ id: 100 }]);
  });
  it("binds file uploads and downloads to the owner while preserving admin reads", async () => {
    await caller(1);
    expect((await db.query("SELECT id FROM storage.objects ORDER BY id")).rows).toEqual([{ id: 1 }]);
    await expect(db.query("INSERT INTO storage.objects VALUES(3,'career-pdfs',$1)",[uid(2)])).rejects.toThrow(/row-level security/);
    await db.query("INSERT INTO storage.objects VALUES(3,'career-pdfs',$1)",[uid(1)]);
    await caller(4);
    expect((await db.query("SELECT id FROM storage.objects ORDER BY id")).rows).toEqual([{ id: 1 },{ id: 2 },{ id: 3 }]);
  });
});