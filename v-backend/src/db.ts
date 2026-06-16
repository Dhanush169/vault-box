import { Pool } from "pg";
import { hashPassword } from "./auth.js";

let pool: Pool | null = null;

function getPool(): Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error(
        "Missing required environment variable: DATABASE_URL. " +
          "Set it to your PostgreSQL connection string."
      );
    }

    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
    });
    
    pool.on("error", (err: Error) => console.error("Unexpected DB client error", err));
  }
  return pool;
}

export const query = (text: string, params?: any[]) => {
  return getPool().query(text, params);
};

export const getClient = async () => {
  return getPool().connect();
};

export async function initializeDatabase() {
  try {
    // Users table
    await query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Add email_verified column if not present
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT FALSE`);

    // Add is_admin column if not present
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE`);

    // Seed default user if configured
    const seedEmail = process.env.SEED_USER_EMAIL;
    const seedPassword = process.env.SEED_USER_PASSWORD;
    if (seedEmail && seedPassword) {
      const existing = await query("SELECT id FROM users WHERE email = $1", [seedEmail]);
      if (existing.rows.length === 0) {
        const hashed = await hashPassword(seedPassword);
        await query(
          "INSERT INTO users (email, password, email_verified, is_admin) VALUES ($1, $2, TRUE, TRUE)",
          [seedEmail, hashed]
        );
        console.log(`Seeded admin user: ${seedEmail}`);
      }
    }

    // Ensure ADMIN_EMAIL user is admin
    const adminEmail = process.env.ADMIN_EMAIL;
    if (adminEmail) {
      await query("UPDATE users SET is_admin = TRUE WHERE email = $1", [adminEmail]);
    }

    // Files table
    await query(`
      CREATE TABLE IF NOT EXISTS files (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) NOT NULL,
        filetype VARCHAR(50) NOT NULL,
        size BIGINT NOT NULL,
        path VARCHAR(500) NOT NULL,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tags JSONB DEFAULT '[]'::jsonb,
        upload_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Migrate tags TEXT → JSONB if needed
    await query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'files' AND column_name = 'tags' AND data_type = 'text'
        ) THEN
          ALTER TABLE files ALTER COLUMN tags DROP DEFAULT;
          ALTER TABLE files ALTER COLUMN tags TYPE JSONB USING tags::jsonb;
          ALTER TABLE files ALTER COLUMN tags SET DEFAULT '[]'::jsonb;
        END IF;
      END $$;
    `);

    // ── File Encryption Metadata (Forensic Standard) ──
    await query(`ALTER TABLE files ADD COLUMN IF NOT EXISTS is_encrypted BOOLEAN DEFAULT FALSE`);
    await query(`ALTER TABLE files ADD COLUMN IF NOT EXISTS data_iv TEXT`);
    await query(`ALTER TABLE files ADD COLUMN IF NOT EXISTS data_tag TEXT`);
    await query(`ALTER TABLE files ADD COLUMN IF NOT EXISTS encrypted_dek TEXT`);
    await query(`ALTER TABLE files ADD COLUMN IF NOT EXISTS dek_iv TEXT`);
    await query(`ALTER TABLE files ADD COLUMN IF NOT EXISTS dek_tag TEXT`);
    await query(`ALTER TABLE files ADD COLUMN IF NOT EXISTS key_version INT DEFAULT 1`);

    // Ensure legacy names are migrated (cleanup)
    await query(`ALTER TABLE files RENAME COLUMN encryption_iv TO data_iv`).catch(() => {});
    await query(`ALTER TABLE files RENAME COLUMN encryption_tag TO data_tag`).catch(() => {});
    await query(`ALTER TABLE files RENAME COLUMN encrypted_aes_key TO encrypted_dek`).catch(() => {});

    // ── Encryption Configuration (Separated Secrets) ──
    await query(`
      CREATE TABLE IF NOT EXISTS enc_config (
        id SERIAL PRIMARY KEY,
        key_name TEXT UNIQUE NOT NULL,
        wrapped_key TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Folders table
    await query(`
      CREATE TABLE IF NOT EXISTS folders (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_folders_owner_id ON folders(owner_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_folders_parent_id ON folders(parent_id)`);

    // Add folder_id column to files
    await query(`
      ALTER TABLE files ADD COLUMN IF NOT EXISTS folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL
    `);

    // Trash table
    await query(`
      CREATE TABLE IF NOT EXISTS trash (
        id SERIAL PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id),
        deleted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_trash_file_id ON trash(file_id)`);

    // Share links table
    await query(`
      CREATE TABLE IF NOT EXISTS share_links (
        id SERIAL PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        token VARCHAR(64) UNIQUE NOT NULL,
        created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMP,
        max_downloads INTEGER,
        download_count INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_share_links_token ON share_links(token)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_share_links_file_id ON share_links(file_id)`);

    // Email verification tokens
    await query(`
      CREATE TABLE IF NOT EXISTS email_verifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token VARCHAR(64) UNIQUE NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Password reset tokens
    await query(`
      CREATE TABLE IF NOT EXISTS password_resets (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token VARCHAR(64) UNIQUE NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        used_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Refresh tokens (stored as SHA-256 hash for security)
    await query(`
      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash ON refresh_tokens(token_hash)`);

    // Access token blacklist (for immediate logout / token revocation)
    await query(`
      CREATE TABLE IF NOT EXISTS token_blacklist (
        id SERIAL PRIMARY KEY,
        jti TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        blacklisted_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_token_blacklist_jti ON token_blacklist(jti)`);

    // ── Intelligent Shared Memories System ──

    // 1. face_embeddings (Fallback to JSONB to ensure compatibility if pgvector is missing)
    await query(`
      CREATE TABLE IF NOT EXISTS face_embeddings (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        embedding JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 2. connections
    await query(`
      CREATE TABLE IF NOT EXISTS connections (
        id SERIAL PRIMARY KEY,
        user1_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user2_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        requester_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        recipient_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user1_id, user2_id)
      )
    `);
    await query(`ALTER TABLE connections ADD COLUMN IF NOT EXISTS requester_id INTEGER REFERENCES users(id) ON DELETE CASCADE`);
    await query(`ALTER TABLE connections ADD COLUMN IF NOT EXISTS recipient_id INTEGER REFERENCES users(id) ON DELETE CASCADE`);
    await query(`CREATE INDEX IF NOT EXISTS idx_connections_u1 ON connections(user1_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_connections_u2 ON connections(user2_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_connections_recipient ON connections(recipient_id)`);

    // 3. file_tags
    await query(`
      CREATE TABLE IF NOT EXISTS file_tags (
        id SERIAL PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        confidence_score FLOAT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(file_id, user_id)
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_file_tags_user_id ON file_tags(user_id)`);

    // Add unique constraint to file_tags if missing
    await query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints 
          WHERE table_name = 'file_tags' AND constraint_type = 'UNIQUE'
        ) THEN
          ALTER TABLE file_tags ADD CONSTRAINT file_tags_file_id_user_id_key UNIQUE (file_id, user_id);
        END IF;
      END $$;
    `).catch(() => {});

    // ── Face Descriptors Cache (The 128D embeddings for every face found) ──
    await query(`
      CREATE TABLE IF NOT EXISTS face_descriptors (
        id SERIAL PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        descriptor JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_face_descriptors_file_id ON face_descriptors(file_id)`);

    // 4. shared_items
    await query(`
      CREATE TABLE IF NOT EXISTS shared_items (
        id SERIAL PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        shared_with_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        connection_id INTEGER REFERENCES connections(id) ON DELETE CASCADE,
        category VARCHAR(20) DEFAULT 'shared',
        permission VARCHAR(20) DEFAULT 'view',
        shared_type VARCHAR(20) DEFAULT 'manual',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(file_id, shared_with_user_id)
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_shared_items_owner ON shared_items(owner_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_shared_items_shared_with ON shared_items(shared_with_user_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_shared_items_connection ON shared_items(connection_id)`);

    // 5. share_consents
    await query(`
      CREATE TABLE IF NOT EXISTS share_consents (
        id SERIAL PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        shared_with INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        method VARCHAR(20) DEFAULT 'manual',
        approved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log("Database initialized successfully");
  } catch (error) {
    console.error("Database initialization error:", error);
    throw error;
  }
}
