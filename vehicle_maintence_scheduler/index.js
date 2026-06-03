const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const axios = require("axios");
const { Log } = require("../logging_middleware/logger");

const BASE_URL = "http://4.224.186.213/evaluation-service";
const TOP_N = parseInt(process.env.TOP_N || "10", 10);

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    Authorization: `Bearer ${process.env.API_TOKEN}`,
    "Content-Type": "application/json",
  },
});

// ── Priority Formula ──────────────────────────────────────────────────────────
// Placement=300, Result=200, Event=100  +  recency bonus (max 100, decays per hour)
const TYPE_WEIGHT = { Placement: 300, Result: 200, Event: 100 };

function getPriority(n) {
  const typeScore  = TYPE_WEIGHT[n.Type] ?? 0;
  const ageHours   = (Date.now() - new Date(n.Timestamp).getTime()) / 3_600_000;
  const recency    = Math.max(0, 100 - ageHours);
  return typeScore + recency;
}

// ── Min-Heap (keeps top-N efficiently) ───────────────────────────────────────
class MinHeap {
  constructor() { this.data = []; }
  get size()    { return this.data.length; }
  peek()        { return this.data[0] ?? null; }

  push(item) {
    this.data.push(item);
    let i = this.data.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p].score <= this.data[i].score) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }

  pop() {
    const top  = this.data[0];
    const last = this.data.pop();
    if (this.data.length) {
      this.data[0] = last;
      let i = 0;
      while (true) {
        let s = i, l = 2*i+1, r = 2*i+2;
        if (l < this.data.length && this.data[l].score < this.data[s].score) s = l;
        if (r < this.data.length && this.data[r].score < this.data[s].score) s = r;
        if (s === i) break;
        [this.data[s], this.data[i]] = [this.data[i], this.data[s]];
        i = s;
      }
    }
    return top;
  }
}

// ── Priority Inbox ────────────────────────────────────────────────────────────
class PriorityInbox {
  constructor(topN) { this.topN = topN; this.heap = new MinHeap(); }

  add(notification) {
    const score = getPriority(notification);
    if (this.heap.size < this.topN) {
      this.heap.push({ score, notification });
    } else if (score > this.heap.peek().score) {
      this.heap.pop();
      this.heap.push({ score, notification });
    }
  }

  getTopN() {
    return [...this.heap.data]
      .sort((a, b) => b.score - a.score)
      .map((e, i) => ({
        rank:      i + 1,
        priority:  +e.score.toFixed(2),
        type:      e.notification.Type,
        message:   e.notification.Message,
        timestamp: e.notification.Timestamp,
        id:        e.notification.ID,
      }));
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  await Log("backend", "info", "service", `Priority Inbox started, fetching top ${TOP_N} notifications`);
  console.log(`\n=== Priority Inbox (Top ${TOP_N}) ===\n`);

  let notifications;
  try {
    await Log("backend", "info", "service", "Fetching notifications from API");
    const res = await api.get("/notifications");
    notifications = res.data.notifications;
    await Log("backend", "info", "service", `Fetched ${notifications.length} notifications`);
    console.log(`Total notifications fetched: ${notifications.length}\n`);
  } catch (err) {
    await Log("backend", "error", "service", `Failed to fetch notifications: ${err.response?.status}`);
    console.error("API error:", err.response?.status, err.response?.data || err.message);
    process.exit(1);
  }

  const inbox = new PriorityInbox(TOP_N);
  for (const n of notifications) inbox.add(n);

  const topN = inbox.getTopN();
  await Log("backend", "info", "service", `Top ${TOP_N} notifications computed successfully`);

  // Print result table
  const line = "─".repeat(100);
  console.log(line);
  console.log(" RANK │ PRIORITY  │ TYPE       │ TIMESTAMP            │ MESSAGE");
  console.log(line);
  for (const n of topN) {
    const rank = String(n.rank).padStart(4);
    const pri  = String(n.priority).padEnd(9);
    const type = n.type.padEnd(10);
    const ts   = n.timestamp.padEnd(20);
    const msg  = n.message.slice(0, 40);
    console.log(` ${rank} │ ${pri} │ ${type} │ ${ts} │ ${msg}`);
  }
  console.log(line);

  require("fs").writeFileSync(
    path.join(__dirname, "priority_inbox_output.json"),
    JSON.stringify({ topN: TOP_N, results: topN }, null, 2)
  );

  await Log("backend", "info", "service", "Priority inbox output saved to file");
  console.log("\nOutput saved to priority_inbox_output.json\n");
}

main();