const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const axios = require("axios");
const { Log } = require("../logging_middleware/logger");

const BASE_URL = "http://4.224.186.213/evaluation-service";

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    Authorization: `Bearer ${process.env.API_TOKEN}`,
    "Content-Type": "application/json",
  },
});

// ── 0-1 Knapsack (Dynamic Programming) ───────────────────────────────────────
// Scale durations by 10 to handle decimals (e.g. 1.5hr → 15 slots)
function knapsack(capacityHours, vehicles) {
  const SCALE = 10;
  const W = Math.floor(capacityHours * SCALE);
  const n = vehicles.length;

  // 1-D DP table
  const dp = new Array(W + 1).fill(0);
  // keep[i][w] = 1 if vehicle i is included at weight limit w
  const keep = Array.from({ length: n }, () => new Uint8Array(W + 1));

  for (let i = 0; i < n; i++) {
    const w = Math.round(vehicles[i].ServiceDuration * SCALE);
    const v = vehicles[i].OperationalImpactScore;
    for (let c = W; c >= w; c--) {
      if (dp[c - w] + v > dp[c]) {
        dp[c] = dp[c - w] + v;
        keep[i][c] = 1;
      }
    }
  }

  // Backtrack to find selected vehicles
  const selected = [];
  let c = W;
  for (let i = n - 1; i >= 0; i--) {
    if (keep[i][c]) {
      selected.push(vehicles[i]);
      c -= Math.round(vehicles[i].ServiceDuration * SCALE);
    }
  }

  const totalHours = selected.reduce((s, v) => s + v.ServiceDuration, 0);
  const totalScore = selected.reduce((s, v) => s + v.OperationalImpactScore, 0);
  return { selected, totalScore, totalHours };
}

// ── API Fetchers ──────────────────────────────────────────────────────────────
async function fetchDepots() {
  await Log("backend", "info", "service", "Fetching depots from API");
  const res = await api.get("/depots");
  await Log("backend", "info", "service", `Fetched ${res.data.depots.length} depots`);
  return res.data.depots;
}

async function fetchVehicles() {
  await Log("backend", "info", "service", "Fetching vehicles from API");
  const res = await api.get("/vehicles");
  await Log("backend", "info", "service", `Fetched ${res.data.vehicles.length} vehicles`);
  return res.data.vehicles;
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  await Log("backend", "info", "service", "Vehicle Maintenance Scheduler started");
  console.log("\n=== Vehicle Maintenance Scheduler ===\n");

  let depots, vehicles;

  try {
    [depots, vehicles] = await Promise.all([fetchDepots(), fetchVehicles()]);
  } catch (err) {
    await Log("backend", "error", "service", `API call failed: ${err.response?.status} - ${JSON.stringify(err.response?.data)}`);
    console.error("API error:", err.response?.status, err.response?.data || err.message);
    process.exit(1);
  }

  // Group vehicles by DepotID
  const byDepot = {};
  for (const d of depots) byDepot[d.ID] = [];
  for (const v of vehicles) {
    if (byDepot[v.DepotID] !== undefined) byDepot[v.DepotID].push(v);
  }

  let grandTotal = 0;
  const results = [];

  for (const depot of depots) {
    const items    = byDepot[depot.ID] || [];
    const capacity = depot.MechanicHours;

    if (items.length === 0) {
      await Log("backend", "warn", "service", `Depot ${depot.ID} has no vehicles`);
      continue;
    }

    await Log("backend", "debug", "service", `Depot ${depot.ID}: running knapsack on ${items.length} vehicles with ${capacity}hr budget`);

    const { selected, totalScore, totalHours } = knapsack(capacity, items);
    grandTotal += totalScore;

    await Log("backend", "info", "service", `Depot ${depot.ID}: scheduled ${selected.length} vehicles, score=${totalScore}, hours=${totalHours.toFixed(2)}/${capacity}`);

    console.log(`── Depot ${depot.ID}  (budget: ${capacity} hrs)`);
    console.log(`   Vehicles available : ${items.length}`);
    console.log(`   Vehicles scheduled : ${selected.length}`);
    console.log(`   Hours used         : ${totalHours.toFixed(2)} / ${capacity}`);
    console.log(`   Importance score   : ${totalScore}`);
    console.log(`   Task IDs           : ${selected.map(v => v.TaskID).join(", ")}`);
    console.log();

    results.push({
      depotID: depot.ID,
      budget: capacity,
      hoursUsed: +totalHours.toFixed(2),
      importanceScore: totalScore,
      scheduledVehicles: selected,
    });
  }

  console.log("══════════════════════════════════════");
  console.log(`GRAND TOTAL IMPORTANCE SCORE: ${grandTotal}`);
  console.log("══════════════════════════════════════\n");

  await Log("backend", "info", "service", `Scheduling complete. Grand total score: ${grandTotal}`);

  require("fs").writeFileSync(
    path.join(__dirname, "scheduling_output.json"),
    JSON.stringify({ grandTotalScore: grandTotal, depots: results }, null, 2)
  );
  console.log("Output saved to scheduling_output.json");
}

main();