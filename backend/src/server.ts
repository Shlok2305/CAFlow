import "dotenv/config";
import { createApp } from "./app.js";
import { signingSecret } from "./modules/auth/session.js";
import { mailConfiguration } from "./modules/auth/mail.js";

signingSecret();
mailConfiguration();

const port = process.env.PORT || 5000;
createApp().listen(port, () => {
  console.log("CAFlow backend listening", { port });
});
