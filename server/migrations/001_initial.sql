CREATE TABLE projects (
  id text PRIMARY KEY,
  project jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_users (
  id text PRIMARY KEY CHECK (id = 'admin'),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
