// Prepares the throwaway Vaultwarden: an account and an organisation.
import { signUp } from "../tools/signup.mjs";

const { SERVER: server, EMAIL: email, PASSWORD: password } = process.env;
await signUp({ server, email, password, organization: "Banc" });
console.log("ok   Vaultwarden is ready");
