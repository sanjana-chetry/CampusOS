import type * as blazeface from "@tensorflow-models/blazeface";
import type * as cocoSsd from "@tensorflow-models/coco-ssd";

export interface GazeResult {
  isLookingAway: boolean;
  direction: "center" | "left" | "right" | "up" | "down";
  yawRatio: number;
}

/**
 * Estimate head/gaze orientation from BlazeFace 6-point landmarks:
 * [0]=rightEye, [1]=leftEye, [2]=nose, [3]=mouth, [4]=rightEar, [5]=leftEar
 */
export function estimateGazeFromFace(face: blazeface.NormalizedFace): GazeResult {
  const landmarks = face.landmarks as number[][] | undefined;
  if (!landmarks || landmarks.length < 4) {
    return { isLookingAway: false, direction: "center", yawRatio: 0.5 };
  }

  const rightEye = landmarks[0];
  const leftEye = landmarks[1];
  const nose = landmarks[2];
  const mouth = landmarks[3];

  const eyeSpan = Math.max(1, Math.abs(leftEye[0] - rightEye[0]));
  const eyeMidX = (rightEye[0] + leftEye[0]) / 2;
  const eyeMidY = (rightEye[1] + leftEye[1]) / 2;

  // Horizontal offset of nose relative to eye midpoint
  const yawOffset = (nose[0] - eyeMidX) / eyeSpan;
  // Vertical offset ratio between eyes, nose, and mouth
  const faceHeight = Math.max(1, mouth[1] - eyeMidY);
  const pitchRatio = (nose[1] - eyeMidY) / faceHeight;

  if (yawOffset > 0.36) {
    return { isLookingAway: true, direction: "left", yawRatio: yawOffset };
  }
  if (yawOffset < -0.36) {
    return { isLookingAway: true, direction: "right", yawRatio: yawOffset };
  }
  if (pitchRatio < 0.25) {
    return { isLookingAway: true, direction: "up", yawRatio: yawOffset };
  }
  if (pitchRatio > 0.85) {
    return { isLookingAway: true, direction: "down", yawRatio: yawOffset };
  }

  return { isLookingAway: false, direction: "center", yawRatio: yawOffset };
}

/**
 * Enhance low-light video frames onto an offscreen canvas before object detection
 * so dim/low-light environments yield more reliable detections.
 */
export function preprocessFrameForDetection(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): HTMLCanvasElement {
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.drawImage(video, 0, 0, w, h);
  const frame = ctx.getImageData(0, 0, w, h);
  const data = frame.data;

  // Sample average luminance
  let lumSum = 0;
  const step = 16;
  let samples = 0;
  for (let i = 0; i < data.length; i += 4 * step) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    samples++;
  }
  const avgLum = samples > 0 ? lumSum / samples : 128;

  // Apply adaptive gain if frame is dim/low-light
  if (avgLum < 85) {
    const gain = Math.min(2.4, 110 / Math.max(20, avgLum));
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.min(255, data[i] * gain);
      data[i + 1] = Math.min(255, data[i + 1] * gain);
      data[i + 2] = Math.min(255, data[i + 2] * gain);
    }
    ctx.putImageData(frame, 0, 0);
  }
  return canvas;
}

/**
 * Sliding-window confirmation tracker to avoid triggering auto-submit from a single unreliable prediction.
 */
export class TemporalPhoneTracker {
  private window: boolean[] = [];
  private readonly windowSize: number;
  private readonly requiredHits: number;

  constructor(windowSize = 5, requiredHits = 3) {
    this.windowSize = windowSize;
    this.requiredHits = requiredHits;
  }

  record(detected: boolean): { confirmed: boolean; hits: number } {
    this.window.push(detected);
    if (this.window.length > this.windowSize) {
      this.window.shift();
    }
    const hits = this.window.filter(Boolean).length;
    return { confirmed: hits >= this.requiredHits, hits };
  }

  reset() {
    this.window = [];
  }
}

export async function detectPhoneInFrame(
  model: cocoSsd.ObjectDetection,
  source: HTMLVideoElement | HTMLCanvasElement
): Promise<{ detected: boolean; score: number }> {
  // Lower minScore to 0.30 so held/angled phones in webcam view are surfaced reliably
  const predictions = await model.detect(source, 20, 0.3);
  const phone = predictions.find((p) => p.class === "cell phone" && p.score >= 0.35);
  return {
    detected: Boolean(phone),
    score: phone ? phone.score : 0,
  };
}

/**
 * Spectral Audio Speech vs. Environmental Noise Classifier.
 * Evaluates energy concentration in the human speech band (300 Hz - 3400 Hz)
 * relative to low-frequency rumble (<250 Hz) and broadband background noise.
 */
export function classifyAudioFrame(
  freqData: Uint8Array,
  sampleRate: number,
  fftSize: number
): { isSpeech: boolean; speechEnergy: number; speechRatio: number } {
  const binHz = sampleRate / fftSize;
  let speechSum = 0;
  let speechBins = 0;
  let totalSum = 0;

  for (let i = 0; i < freqData.length; i++) {
    const hz = i * binHz;
    const val = freqData[i];
    totalSum += val;
    if (hz >= 300 && hz <= 3400) {
      speechSum += val;
      speechBins++;
    }
  }

  const speechEnergy = speechBins > 0 ? speechSum / speechBins : 0;
  const speechRatio = totalSum > 0 ? speechSum / totalSum : 0;

  // Speech concentrates energy in 300-3400 Hz (>48% of total spectrum) with sufficient amplitude
  const isSpeech = speechEnergy > 38 && speechRatio > 0.48;
  return { isSpeech, speechEnergy, speechRatio };
}
