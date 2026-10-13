import { existsSync } from "node:fs";

// Next lädt .env.local im Testmodus bewusst nicht; für DB-Tests lokal explizit laden.
// In CI werden die Variablen direkt gesetzt.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
