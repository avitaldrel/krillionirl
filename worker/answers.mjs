import { DurableObject } from 'cloudflare:workers'

// The anonymous table has no reference back to a game. A separate receipt
// makes resending a batch after an interruption harmless.
export class Answers extends DurableObject {
  append(batch, rows) {
    const { sql, kv } = this.ctx.storage
    if (kv.get(batch)) return
    this.ctx.storage.transactionSync(() => {
      sql.exec(`CREATE TABLE IF NOT EXISTS answers (
        prompt TEXT, judge TEXT, object TEXT, votes INTEGER, players INTEGER, time INTEGER
      )`)
      for (const { prompt, judge, object, votes, players, time } of rows)
        sql.exec('INSERT INTO answers VALUES (?, ?, ?, ?, ?, ?)',
          prompt, judge, object, votes, players, time)
      kv.put(batch, true)
    })
  }
}
