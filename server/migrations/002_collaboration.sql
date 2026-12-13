CREATE TABLE users (
  id text PRIMARY KEY,
  password_hash text NOT NULL,
  is_admin boolean NOT NULL DEFAULT false,
  session_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO users (id, password_hash, is_admin)
SELECT id, password_hash, true FROM admin_users;

ALTER TABLE projects ADD COLUMN owner_id text REFERENCES users(id);
UPDATE projects SET owner_id = 'admin';
ALTER TABLE projects ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE projects ADD COLUMN revision bigint NOT NULL DEFAULT 1;

CREATE TABLE password_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  policy jsonb NOT NULL
);

CREATE TABLE project_shares (
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('reader', 'editor')),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE project_share_links (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('reader', 'editor')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project_link_visits (
  link_id text NOT NULL REFERENCES project_share_links(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (link_id, user_id)
);
