import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "..", "public");

const app = express();
app.use(express.static(publicDir));

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Dapur Kacau berjalan di http://localhost:${port}`);
});
