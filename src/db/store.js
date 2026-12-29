import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  beer_id INTEGER NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments TEXT,
  user_email TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ratings_beer_id ON ratings (beer_id);

CREATE TABLE IF NOT EXISTS request_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  user_email TEXT,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  url TEXT NOT NULL,
  query TEXT,
  status_code INTEGER,
  response_time_ms INTEGER,
  ip TEXT,
  user_agent TEXT
);
`;

/**
 * @typedef {object} RatingRecord
 * @property {number} id
 * @property {number} beer_id
 * @property {number} rating
 * @property {string | null} comments
 * @property {string} user_email
 * @property {string} created_at
 */

/**
 * @typedef {object} RequestLogInput
 * @property {string} timestamp
 * @property {string | null} userEmail
 * @property {string} method
 * @property {string} path
 * @property {string} url
 * @property {Record<string, unknown> | string | null} query
 * @property {number} statusCode
 * @property {number} responseTimeMs
 * @property {string | null} ip
 * @property {string | null} userAgent
 */

/**
 * SQLite-backed persistence for ratings and request logs.
 */
export class SqliteStore {
  /**
   * @param {string} databasePath Use `:memory:` for tests.
   */
  constructor(databasePath) {
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    }

    this.db = new DatabaseSync(databasePath);
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec('PRAGMA busy_timeout = 5000');
    if (databasePath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL');
    }
    this.db.exec(SCHEMA);

    this.insertRatingStmt = this.db.prepare(`
      INSERT INTO ratings (beer_id, rating, comments, user_email, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    this.listRatingsStmt = this.db.prepare(`
      SELECT id, beer_id, rating, comments, user_email, created_at
      FROM ratings
      WHERE beer_id = ?
      ORDER BY id ASC
    `);
    this.insertLogStmt = this.db.prepare(`
      INSERT INTO request_logs (
        timestamp, user_email, method, path, url, query,
        status_code, response_time_ms, ip, user_agent
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.listLogsStmt = this.db.prepare(`
      SELECT id, timestamp, user_email, method, path, url, query,
             status_code, response_time_ms, ip, user_agent
      FROM request_logs
      ORDER BY id ASC
    `);
  }

  /**
   * @param {{ beerId: number, rating: number, comments: string | null, userEmail: string, createdAt: string }} input
   * @returns {RatingRecord}
   */
  insertRating(input) {
    const result = this.insertRatingStmt.run(
      input.beerId,
      input.rating,
      input.comments,
      input.userEmail,
      input.createdAt,
    );

    return {
      id: Number(result.lastInsertRowid),
      beer_id: input.beerId,
      rating: input.rating,
      comments: input.comments,
      user_email: input.userEmail,
      created_at: input.createdAt,
    };
  }

  /**
   * @param {number} beerId
   * @returns {RatingRecord[]}
   */
  listRatings(beerId) {
    return this.listRatingsStmt.all(beerId).map((row) => ({
      id: Number(row.id),
      beer_id: Number(row.beer_id),
      rating: Number(row.rating),
      comments: row.comments ?? null,
      user_email: String(row.user_email),
      created_at: String(row.created_at),
    }));
  }

  /**
   * @param {RequestLogInput} entry
   */
  insertRequestLog(entry) {
    const query =
      entry.query === null || entry.query === undefined
        ? null
        : typeof entry.query === 'string'
          ? entry.query
          : JSON.stringify(entry.query);

    this.insertLogStmt.run(
      entry.timestamp,
      entry.userEmail,
      entry.method,
      entry.path,
      entry.url,
      query,
      entry.statusCode,
      entry.responseTimeMs,
      entry.ip,
      entry.userAgent,
    );
  }

  /**
   * @returns {object[]}
   */
  listRequestLogs() {
    return this.listLogsStmt.all().map((row) => ({
      id: Number(row.id),
      timestamp: String(row.timestamp),
      user_email: row.user_email ?? null,
      method: String(row.method),
      path: String(row.path),
      url: String(row.url),
      query: row.query ?? null,
      status_code: row.status_code === null ? null : Number(row.status_code),
      response_time_ms: row.response_time_ms === null ? null : Number(row.response_time_ms),
      ip: row.ip ?? null,
      user_agent: row.user_agent ?? null,
    }));
  }

  close() {
    this.db.close();
  }
}

/**
 * @param {string} databasePath
 * @returns {SqliteStore}
 */
export function createStore(databasePath) {
  return new SqliteStore(databasePath);
}
