import fs from 'node:fs/promises';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import netlify from '@netlify/vite-plugin';
import { getDatabase } from '@netlify/database';

function applyLocalNetlifyMigrations(): Plugin {
  return {
    name: 'nottoday-local-migrations',
    apply: 'serve',
    async configureServer(server) {
      const dbUrl = process.env.NETLIFY_DB_URL?.trim();
      if (!dbUrl) {
        return;
      }

      const migrationsDir = path.resolve(
        server.config.root,
        'netlify/database/migrations'
      );

      try {
        const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
        const sqlFiles = entries
          .filter((entry) => entry.isFile() && /^\d+_.+\.sql$/.test(entry.name))
          .map((entry) => entry.name)
          .sort((a, b) => a.localeCompare(b));

        if (sqlFiles.length === 0) {
          return;
        }

        const db = getDatabase();
        const client = await db.pool.connect();
        try {
          await client.query(`
            CREATE SCHEMA IF NOT EXISTS netlify;
            CREATE TABLE IF NOT EXISTS netlify.migrations (
              name TEXT PRIMARY KEY,
              applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
          `);

          const appliedResult = await client.query(
            'SELECT name FROM netlify.migrations'
          );
          const applied = new Set(
            (appliedResult.rows as Array<{ name: string }>).map((r) => r.name)
          );

          for (const filename of sqlFiles) {
            const migrationName = filename.slice(0, -'.sql'.length);
            if (applied.has(migrationName)) {
              continue;
            }
            const sql = await fs.readFile(
              path.join(migrationsDir, filename),
              'utf8'
            );
            await client.query('BEGIN');
            try {
              await client.query(sql);
              await client.query(
                'INSERT INTO netlify.migrations (name) VALUES ($1) ON CONFLICT DO NOTHING',
                [migrationName]
              );
              await client.query('COMMIT');
            } catch (err) {
              await client.query('ROLLBACK');
              throw err;
            }
          }
        } finally {
          client.release();
        }
      } catch (err) {
        server.config.logger.warn(
          `[nottoday] Local DB migration check skipped: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    netlify({ edgeFunctions: { enabled: false } }),
    applyLocalNetlifyMigrations(),
  ],
});
