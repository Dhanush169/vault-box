import * as faceapi from "@vladmandic/face-api";
import { Canvas, Image, ImageData, createCanvas, loadImage } from "canvas";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// Polyfill for face-api.js in Node.js
const { env } = faceapi;
env.monkeyPatch({ Canvas, Image, ImageData } as any);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MODELS_URL = path.join(__dirname, "..", "..", "node_modules", "@vladmandic", "face-api", "model");

let modelsLoaded = false;

export async function initFaceDetection() {
  if (modelsLoaded) return;
  
  try {
    if (!fs.existsSync(MODELS_URL)) {
      console.warn(`[FaceAPI] Models directory not found at ${MODELS_URL}. Face clustering will not work unless models are downloaded.`);
      return;
    }

    console.log("[FaceAPI] Loading Tensor models for face recognition...");
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromDisk(MODELS_URL),
      faceapi.nets.faceLandmark68Net.loadFromDisk(MODELS_URL),
      faceapi.nets.faceRecognitionNet.loadFromDisk(MODELS_URL)
    ]);
    modelsLoaded = true;
    console.log("[FaceAPI] Models loaded successfully.");
  } catch (error) {
    console.error("[FaceAPI] Failed to load models:", error);
  }
}

/**
 * Extracts 128D face descriptors from an image buffer
 */
export async function processImageForFaces(buffer: Buffer): Promise<Float32Array[]> {
  if (!modelsLoaded) {
    throw new Error("Face models not loaded");
  }

  // Convert buffer to an HTMLImageElement-like object via canvas
  const img = await loadImage(buffer);
  
  // Detect all faces, find landmarks, and compute descriptors
  const detections = await faceapi.detectAllFaces(img as any)
    .withFaceLandmarks()
    .withFaceDescriptors();

  return detections.map(d => d.descriptor);
}

/**
 * Compares two face descriptors and returns true if they belong to the same person.
 * Euclidean distance threshold < 0.45 is generally highly accurate for SSD MobileNet V1.
 */
export function isSamePerson(desc1: Float32Array, desc2: Float32Array, threshold = 0.45): boolean {
  const distance = faceapi.euclideanDistance(desc1, desc2);
  return distance < threshold;
}

/**
 * Match a set of descriptors against a known mapped embedding securely.
 */
export function matchDetectedFacesToUser(
  detectedDescriptors: Float32Array[], 
  userBaseEmbedding: Float32Array, 
  threshold = 0.53  // Increased from 0.45 to 0.53 for much better match rates
): { isPresent: boolean, confidence: number } {
  let bestDistance = Number.MAX_VALUE;

  for (const desc of detectedDescriptors) {
    const dist = faceapi.euclideanDistance(desc, userBaseEmbedding);
    if (dist < bestDistance) {
      bestDistance = dist;
    }
  }

  // Confidence mapping: 0 distance = 100%, threshold distance = 0%ish. We cap at 1.
  const confidence = Math.max(0, 1 - (bestDistance / threshold));
  return {
    isPresent: bestDistance < threshold,
    confidence
  };
}
