# Custom YOLO Mobile Phone Detection Pipeline

This directory contains the training, low-light augmentation, and evaluation pipeline for a custom YOLO mobile phone detector designed for CampusOS proctoring.

> **Status:** Pipeline implemented and ready for training. No model weights are pre-trained in this repository because a labeled dataset (including hard-negative samples) must be supplied first.

## Dataset Structure
Place your labeled dataset under `ml/phone_detector/dataset/`:
```text
dataset/
  images/
    train/   # Phone images (various models, hand positions, angles) + hard negatives (calculators, remotes, power banks)
    val/
    test/
  labels/
    train/   # YOLO format .txt files (class 0 = mobile_phone); empty .txt for hard-negative images
    val/
    test/
```

## 1. Generate Dim & Low-Light Augmentations
```bash
python augment_lowlight.py --images-dir dataset/images/train --labels-dir dataset/labels/train
```

## 2. Train & Export to ONNX
```bash
python train.py --data data.yaml --base-model yolov8n.pt --epochs 80 --imgsz 640
```

## 3. Evaluate (Precision, Recall, F1, Confusion Matrix)
```bash
python evaluate.py --weights runs/phone_detector/custom_phone_yolo/weights/best.pt --data data.yaml --split test
```
