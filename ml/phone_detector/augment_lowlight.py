"""
Generate dim, low-light, and orientation-augmented training samples for YOLO phone detection.
Preserves YOLO bounding box labels when applying photometric (brightness/gamma/noise) transforms.
"""
import argparse
from pathlib import Path
import shutil
import cv2
import numpy as np


def adjust_gamma(image: np.ndarray, gamma: float) -> np.ndarray:
    inv_gamma = 1.0 / gamma
    table = np.array([((i / 255.0) ** inv_gamma) * 255 for i in np.arange(0, 256)]).astype("uint8")
    return cv2.LUT(image, table)


def add_low_light_noise(image: np.ndarray, scale: float = 0.45) -> np.ndarray:
    dark = (image.astype(np.float32) * scale).astype(np.float32)
    noise = np.random.normal(0, 8.0, image.shape).astype(np.float32)
    return np.clip(dark + noise, 0, 255).astype(np.uint8)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--images-dir", default="dataset/images/train")
    parser.add_argument("--labels-dir", default="dataset/labels/train")
    args = parser.parse_args()

    img_dir = Path(args.images_dir)
    lbl_dir = Path(args.labels_dir)
    if not img_dir.exists():
        print(f"Images directory not found: {img_dir}")
        return

    count = 0
    for img_path in list(img_dir.glob("*.jpg")) + list(img_dir.glob("*.png")):
        if "_lowlight" in img_path.stem or "_dim" in img_path.stem:
            continue
        img = cv2.imread(str(img_path))
        if img is None:
            continue
        lbl_path = lbl_dir / f"{img_path.stem}.txt"

        # 1. Dim condition (gamma 0.55)
        dim_img = adjust_gamma(img, 0.55)
        cv2.imwrite(str(img_dir / f"{img_path.stem}_dim{img_path.suffix}"), dim_img)
        if lbl_path.exists():
            shutil.copy(lbl_path, lbl_dir / f"{img_path.stem}_dim.txt")

        # 2. Low-light noisy condition
        low_img = add_low_light_noise(img, scale=0.35)
        cv2.imwrite(str(img_dir / f"{img_path.stem}_lowlight{img_path.suffix}"), low_img)
        if lbl_path.exists():
            shutil.copy(lbl_path, lbl_dir / f"{img_path.stem}_lowlight.txt")

        count += 1

    print(f"Generated dim and low-light augmentations for {count} base images.")


if __name__ == "__main__":
    main()
