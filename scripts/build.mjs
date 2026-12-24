import { copyFileSync, cpSync } from "node:fs";

cpSync("public", "dist/web", { recursive: true });
copyFileSync("src/server/schema.sql", "dist/server/schema.sql");
const font = "node_modules/@fontsource-variable/dm-sans/";
copyFileSync(`${font}files/dm-sans-latin-wght-normal.woff2`, "dist/web/font.woff2");
copyFileSync(`${font}LICENSE`, "dist/web/font-license.txt");
