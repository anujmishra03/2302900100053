const { Log } = require("./logger");

async function test() {
  console.log("=== Testing Logging Middleware ===\n");

  await Log("backend", "info",  "middleware", "Logging middleware initialized successfully");
  await Log("backend", "error", "handler",    "received string, expected bool");
  await Log("backend", "fatal", "db",         "Critical database connection failure.");
  await Log("backend", "debug", "service",    "Vehicle scheduler service started");
  await Log("backend", "warn",  "service",    "High memory usage detected in scheduler");

  console.log("\n=== Test Complete ===");
}

test();