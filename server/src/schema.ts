// Drizzle schema for this space.
//
// One row per game: the whole game state (players, roles, phase, night
// actions, journal) is a single JSON document the narrator's client owns and
// rewrites atomically on every change, so a night can never be half-applied.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const games = sqliteTable("games", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  state: text("state").notNull(),
  status: text("status", { enum: ["setup", "playing", "finished"] })
    .notNull()
    .default("setup"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
