import fs from "fs";
import https from "https";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.join(__dirname, "../models");
const BASE_URL = "https://raw.githubusercontent.com/vladmandic/face-api/master/model/";

const files = [
  "ssd_mobilenetv1_model-weights_manifest.json",
  "ssd_mobilenetv1_model-shard1",
  "ssd_mobilenetv1_model-shard2",
  "face_landmark_68_model-weights_manifest.json",
  "face_landmark_68_model-shard1",
  "face_recognition_model-weights_manifest.json",
  "face_recognition_model-shard1",
  "face_recognition_model-shard2"
];

if (!fs.existsSync(MODELS_DIR)) {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
}

async function downloadFile(filename) {
  return new Promise((resolve, reject) => {
    const dest = path.join(MODELS_DIR, filename);
    if (fs.existsSync(dest)) {
      console.log(`Skipping ${filename} (already exists)`);
      return resolve();
    }
    const file = fs.createWriteStream(dest);
    https.get(BASE_URL + filename, (response) => {
      response.pipe(file);
      file.on("finish", () => {
        file.close();
        console.log(`Downloaded ${filename}`);
        resolve();
      });
    }).on("error", (err) => {
      fs.unlink(dest, () => {});
      reject(err);
    });
  });
}

async function run() {
  console.log("Downloading Face-API models...");
  for (const f of files) {
    try {
      await downloadFile(f);
    } catch (e) {
      console.error(`Error downloading ${f}:`, e);
    }
  }
  console.log("Downloads complete!");
}

run();
