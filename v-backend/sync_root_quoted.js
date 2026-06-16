import crypto from "crypto";
import fs from "fs";

const envPath = "c:\\Users\\Dhanush HK\\OneDrive\\Desktop\\vault-box-storage-be2\\vault-box-storage-be2\\v-backend\\.env";

// 1. Generate NEW RSA-4096 pair (Atomic Reset again to be safe)
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 4096,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

// 2. Generate NEW 32-byte Master KEK
const masterKek = crypto.randomBytes(32);

// 3. Wrap KEK
const wrappedKek = crypto.publicEncrypt(
  { key: publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
  masterKek
);

// 4. Encode
const pubB64 = Buffer.from(publicKey).toString("base64");
const privB64 = Buffer.from(privateKey).toString("base64");
const wrappedKekB64 = wrappedKek.toString("base64");

// 5. Update .env atomically WITH QUOTES
let content = fs.readFileSync(envPath, "utf8");
content = content.split("\n").filter(line => 
  !line.startsWith("RSA_PUBLIC_KEY=") && 
  !line.startsWith("RSA_PRIVATE_KEY=") && 
  !line.startsWith("MASTER_ENCRYPTED_KEK=")
).join("\n").trim();

content += `\n\n# ─── Encryption (RSA-4096 keys, atomic sync + quoted) ───────────────────\n`;
content += `RSA_PUBLIC_KEY="${pubB64}"\n`;
content += `RSA_PRIVATE_KEY="${privB64}"\n`;
content += `MASTER_ENCRYPTED_KEK="${wrappedKekB64}"\n`;

fs.writeFileSync(envPath, content);
console.log("ROOT_SYNC_COMPLETE_QUOTED");
