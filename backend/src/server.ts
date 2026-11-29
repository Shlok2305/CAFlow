import "dotenv/config";
import { createApp } from "./app.js";

if (!process.env.JWT_SECRET?.trim()) {
  console.error("FATAL: JWT_SECRET environment variable is missing. Server cannot start.");
  process.exit(1);
}

const port = process.env.PORT || 5000;
createApp().listen(port, () => {
  console.log("CAFlow backend listening", { port });
});
