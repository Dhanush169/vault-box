import "dotenv/config";
import pg from "pg";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

pool.query("SELECT NOW()")
  .then((res) => {
    console.log("CONNECTION_SUCCESS:", res.rows[0]);
    process.exit(0);
  })
  .catch((err) => {
    console.error("CONNECTION_ERROR:", err.message);
    process.exit(1);
  });
