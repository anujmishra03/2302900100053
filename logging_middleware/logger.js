const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const axios = require("axios");

const LOG_API = "http://4.224.186.213/evaluation-service/logs";

async function Log(stack, level, pkg, message) {
  const token = process.env.API_TOKEN;

  if (!token || token === "paste_your_fresh_token_here") {
    console.error("[Logger] ✗ API_TOKEN not set in .env file");
    return null;
  }

  const body = {
    stack,
    level,
    package: pkg,
    message,
  };

  try {
    const res = await axios.post(LOG_API, body, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });
    console.log(`[Logger] ✓ ${level.toUpperCase()} [${stack}/${pkg}]: ${message}`);
    return res.data;
  } catch (err) {
    const status = err.response?.status;
    const data = err.response?.data;
    console.error(`[Logger] ✗ Failed (${status}):`, data || err.message);
    return null;
  }
}

module.exports = { Log };