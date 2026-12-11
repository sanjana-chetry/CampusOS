"""
Evaluate trained YOLO mobile phone detector on validation/test split.
Computes Precision, Recall, F1-score, mAP@0.5, and Confusion Matrix.
"""
import argparse
import json
from pathlib import Path
from ultralytics import YOLO


def main():
    parser = argparse.ArgumentParser(description="Evaluate custom YOLO mobile phone detector")
    parser.add_argument("--weights", required=True, help="Path to trained .pt or .onnx weights")
    parser.add_argument("--data", default="data.yaml", help="Path to data.yaml")
    parser.add_argument("--split", default="test", choices=["val", "test"])
    parser.add_argument("--conf", type=float, default=0.45)
    parser.add_argument("--out", default="evaluation_report.json")
    args = parser.parse_args()

    model = YOLO(args.weights)
    metrics = model.val(data=args.data, split=args.split, conf=args.conf)

    precision = float(metrics.box.mp)
    recall = float(metrics.box.mr)
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    map50 = float(metrics.box.map50)
    map50_95 = float(metrics.box.map)
    cm = metrics.confusion_matrix.matrix.tolist() if metrics.confusion_matrix is not None else []

    report = {
        "weights": args.weights,
        "split": args.split,
        "confidence_threshold": args.conf,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1_score": round(f1, 4),
        "mAP50": round(map50, 4),
        "mAP50_95": round(map50_95, 4),
        "confusion_matrix": cm,
    }

    Path(args.out).write_text(json.dumps(report, indent=2))
    print("=== Evaluation Summary ===")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
