import {sqliteTable,text,integer} from "drizzle-orm/sqlite-core"

export const sessions=sqliteTable("sessions",{
 id:text("id").primaryKey(),
 owner:text("owner").notNull(),
 ciphertext:text("ciphertext").notNull(),
 expires:integer("expires").notNull()
})
export const limits=sqliteTable("limits",{
 id:text("id").primaryKey(),
 attempts:integer("attempts").notNull(),
 expires:integer("expires").notNull()
})
