"""
Train a custom YOLO mobile phone detection model with orientation, scale, and low-light augmentations,
and export to ONNX for deployment.
"""
import argparse
from pathlib import Path
from ultralytics import YOLO


def main():
    parser = argparse.ArgumentParser(description="Train custom YOLO mobile phone detector")
    parser.add_argument("--data", default="data.yaml", help="Path to data.yaml")
    parser.add_argument("--base-model", default="yolov8n.pt", help="Base YOLO weights")
    parser.add_argument("--epochs", type=int, default=80)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--project", default="runs/phone_detector")
    parser.add_argument("--name", default="custom_phone_yolo")
    args = parser.parse_args()

    data_path = Path(args.data)
    if not data_path.exists():
        raise FileNotFoundError(f"Dataset config not found: {data_path}")

    model = YOLO(args.base_model)
    model.train(
        data=str(data_path),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        project=args.project,
        name=args.name,
        # Augmentations for hand orientations, phone sizes, and dim/low-light scenes
        hsv_h=0.015,
        hsv_s=0.6,
        hsv_v=0.65,
        degrees=25.0,
        translate=0.1,
        scale=0.5,
        perspective=0.001,
        fliplr=0.5,
        mosaic=1.0,
        mixup=0.15,
        patience=20,
    )

    best_weights = Path(args.project) / args.name / "weights" / "best.pt"
    if best_weights.exists():
        trained = YOLO(str(best_weights))
        onnx_path = trained.export(format="onnx", imgsz=args.imgsz, simplify=True)
        print(f"Exported ONNX model to: {onnx_path}")


if __name__ == "__main__":
    main()
