// Neon connection check: serves the Postgres version at http://localhost:3000.
// DATABASE_URL lives in .env.local (written by the Neon CLI), so load that
// file with Node's built-in loader instead of dotenv (which only reads .env).
process.loadEnvFile(".env.local");

const http = require("http");
const { neon } = require("@neondatabase/serverless");

const sql = neon(process.env.DATABASE_URL);

const requestHandler = async (req, res) => {
  try {
    const result = await sql`SELECT version()`;
    const { version } = result[0];
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end(version);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Database query failed");
  }
};

http.createServer(requestHandler).listen(3000, () => {
  console.log("Server running at http://localhost:3000");
});
