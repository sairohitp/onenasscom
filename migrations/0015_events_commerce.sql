-- Events commerce (feature repository: events.tickets, discounts, orders, pending payments, cancel and refund, access,
-- support, overview, details, rules). One order holds one or more tickets (registrations); orders carry the payment life.

ALTER TABLE events ADD COLUMN event_type TEXT NOT NULL DEFAULT 'registration' CHECK (event_type IN ('registration','ticketing','rsvp'));
ALTER TABLE events ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private'));
ALTER TABLE events ADD COLUMN unique_attendee INTEGER NOT NULL DEFAULT 1;     -- one ticket per email address
ALTER TABLE events ADD COLUMN unique_buyer INTEGER NOT NULL DEFAULT 0;        -- one completed order per buyer
ALTER TABLE events ADD COLUMN allowed_emails TEXT NOT NULL DEFAULT '';        -- addresses or @domains, one per line; empty allows all
ALTER TABLE events ADD COLUMN offline_payment INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN offline_instructions TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN attendee_form_id TEXT;                          -- forms.id asked once per ticket
ALTER TABLE events ADD COLUMN seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN seo_description TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN seo_keywords TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN videos TEXT NOT NULL DEFAULT '';                -- YouTube links, one per line
ALTER TABLE events ADD COLUMN max_per_order INTEGER NOT NULL DEFAULT 10;
ALTER TABLE events ADD COLUMN gst_number TEXT NOT NULL DEFAULT '';            -- tax details of the event (KYC and tax)
ALTER TABLE events ADD COLUMN pan TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN visits INTEGER NOT NULL DEFAULT 0;

ALTER TABLE ticket_types ADD COLUMN kind TEXT NOT NULL DEFAULT 'standard' CHECK (kind IN ('standard','donation'));
ALTER TABLE ticket_types ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE ticket_types ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE ticket_types ADD COLUMN sale_starts TEXT;                         -- YYYY-MM-DDTHH:MM in the event's zone; NULL = open
ALTER TABLE ticket_types ADD COLUMN sale_ends TEXT;
ALTER TABLE ticket_types ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL COLLATE NOCASE,
  buyer_phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending','offline','awaiting_approval','completed','incomplete','cancelled')),
  method TEXT NOT NULL DEFAULT 'free' CHECK (method IN ('free','online','offline')),
  subtotal INTEGER NOT NULL DEFAULT 0,          -- paise
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  discount_id TEXT,
  payment_ref TEXT,                             -- Razorpay payment link id
  payment_id TEXT,
  offline_ref TEXT NOT NULL DEFAULT '',         -- cheque or deposit reference recorded on confirmation
  gstin TEXT NOT NULL DEFAULT '',
  gst_company TEXT NOT NULL DEFAULT '',
  gst_address TEXT NOT NULL DEFAULT '',
  gst_state TEXT NOT NULL DEFAULT '',
  gst_pin TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  refund_amount INTEGER NOT NULL DEFAULT 0,
  refund_status TEXT NOT NULL DEFAULT '' CHECK (refund_status IN ('','requested','processed')),
  refund_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  cancelled_at INTEGER,
  updated_by TEXT
);
CREATE INDEX orders_event ON orders(event_id, status, created_at);
CREATE INDEX orders_user ON orders(user_id);
CREATE INDEX orders_payment ON orders(payment_ref);

ALTER TABLE registrations ADD COLUMN order_id TEXT;
ALTER TABLE registrations ADD COLUMN answers TEXT NOT NULL DEFAULT '{}';     -- attendee form answers by question id
ALTER TABLE registrations ADD COLUMN seat TEXT NOT NULL DEFAULT '';
ALTER TABLE registrations ADD COLUMN bib TEXT NOT NULL DEFAULT '';
ALTER TABLE registrations ADD COLUMN source TEXT NOT NULL DEFAULT 'online';  -- online, manual, upload, invitation
CREATE INDEX registrations_order ON registrations(order_id);

-- Every registration so far becomes an order of one ticket, numbered in creation order.
INSERT INTO orders (id, number, event_id, user_id, buyer_name, buyer_email, buyer_phone, organization, status, method, subtotal, total, payment_ref, payment_id, created_at, completed_at, cancelled_at)
  SELECT r.id, 'ON' || printf('%06d', ROW_NUMBER() OVER (ORDER BY r.created_at, r.id)), r.event_id, r.user_id, r.name, r.email, r.phone, r.organization,
    CASE r.status WHEN 'confirmed' THEN 'completed' WHEN 'checked_in' THEN 'completed' WHEN 'cancelled' THEN 'cancelled' WHEN 'awaiting_approval' THEN 'awaiting_approval' ELSE 'pending' END,
    CASE WHEN r.amount > 0 THEN 'online' ELSE 'free' END, r.amount, r.amount, r.payment_ref, r.payment_id, r.created_at,
    CASE WHEN r.status IN ('confirmed','checked_in') THEN r.created_at END, CASE WHEN r.status = 'cancelled' THEN r.created_at END
  FROM registrations r;
UPDATE registrations SET order_id = id WHERE order_id IS NULL;
INSERT OR REPLACE INTO meta (key, value) VALUES ('order_seq', (SELECT COUNT(*) FROM orders));

CREATE TABLE discounts (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('code','bulk','flat')),  -- code: needs the code; bulk: from min_qty tickets; flat: everyone
  code TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  percent INTEGER NOT NULL DEFAULT 0,          -- 1 to 100, or 0 when amount is used
  amount INTEGER NOT NULL DEFAULT 0,           -- paise off the order
  min_qty INTEGER NOT NULL DEFAULT 1,
  max_uses INTEGER,                            -- NULL = unlimited
  starts_on TEXT,
  ends_on TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX discounts_code ON discounts(event_id, code) WHERE code != '';

-- Questions from the public page, buyers' cancellation requests and issue reports, answered by the organisers.
CREATE TABLE event_questions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('question','cancellation','issue')),
  issue_type TEXT NOT NULL DEFAULT '',
  order_id TEXT,
  user_id TEXT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
  reply TEXT NOT NULL DEFAULT '',
  replied_by TEXT,
  replied_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX event_questions_event ON event_questions(event_id, status, created_at);

-- Private events: invitations by address and requests from visitors who were not invited.
CREATE TABLE event_invites (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'invited' CHECK (source IN ('invited','request')),
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','requested','declined')),
  note TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  at INTEGER NOT NULL,
  decided_by TEXT,
  PRIMARY KEY (event_id, email)
);

CREATE TABLE event_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX event_activity_event ON event_activity(event_id, at);

-- Events that already sell paid tickets are ticketing events.
UPDATE events SET event_type = 'ticketing' WHERE id IN (SELECT event_id FROM ticket_types WHERE price > 0);
