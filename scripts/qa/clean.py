# Removes the rows scripts/qa/*.mjs write to the local D1 file (never production).
import glob,os,sqlite3
# The app's database is the largest file in the local D1 folder.
db=sqlite3.connect(max(glob.glob('.wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite'),key=os.path.getsize))
tabs=[r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
cols={t:[c[1] for c in db.execute(f"PRAGMA table_info({t})")] for t in tabs}
ev=[r[0] for r in db.execute("SELECT id FROM events WHERE title LIKE 'QA %'")]
orgs=[r[0] for r in db.execute("SELECT id FROM organizations WHERE name LIKE 'QA %'")]
users=[r[0] for r in db.execute("SELECT id FROM users WHERE email LIKE 'qa-%@test.local'")]
def wipe(ids,keys,skip):
  for t in tabs:
    if t==skip: continue
    for c in keys:
      if c in cols[t]:
        for i in ids: db.execute(f"DELETE FROM {t} WHERE {c}=?",(i,))
wipe(ev,['event_id'],'events'); wipe(orgs,['org_id','owner_id'],'organizations')
for i in ev: db.execute("DELETE FROM events WHERE id=?",(i,))
for i in orgs: db.execute("DELETE FROM organizations WHERE id=?",(i,))
db.execute("DELETE FROM items WHERE id LIKE 'qa-item-%'")
# Campaigns and other spaces the QA scripts create, with their records and everything hanging off them.
sp=[r[0] for r in db.execute("SELECT id FROM spaces WHERE name LIKE 'QA %'")]
its=[r[0] for s_ in sp for r in db.execute("SELECT id FROM items WHERE space_id=?",(s_,))]
wipe(its,['item_id','from_item','to_item','source_item_id'],'items')
wipe(sp,['space_id'],'spaces')
for i in sp: db.execute("DELETE FROM spaces WHERE id=?",(i,))
db.execute("DELETE FROM files WHERE owner_kind='organization' AND owner_id NOT IN (SELECT id FROM organizations)")
wipe(users,['user_id','actor_id','uploaded_by','created_by'],'users')
for i in users: db.execute("DELETE FROM users WHERE id=?",(i,))
db.execute("DELETE FROM auth_flows WHERE email LIKE 'qa-%@test.local'")
db.commit(); print('cleaned', len(ev), len(orgs), len(users), len(sp))
