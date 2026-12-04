"""Export the trained keep/drop model to ONNX with int8 dynamic quantisation.

    python training/export_onnx.py --model training/out --out training/out/onnx-export

Uses optimum[onnxruntime] when installed, otherwise torch.onnx plus
onnxruntime.quantization. The output folder follows the transformers.js layout:
config and tokenizer files at the top, onnx/model.onnx and onnx/model_quantized.onnx.
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BROWSER_LIMIT_MB = 60


def mb(path: str) -> float:
    return os.path.getsize(path) / (1024 * 1024)


def export_with_optimum(model_dir: str, onnx_dir: str) -> tuple[str, str | None]:
    from optimum.onnxruntime import ORTModelForTokenClassification, ORTQuantizer
    from optimum.onnxruntime.configuration import AutoQuantizationConfig

    ort_model = ORTModelForTokenClassification.from_pretrained(model_dir, export=True)
    ort_model.save_pretrained(onnx_dir)
    fp32 = os.path.join(onnx_dir, "model.onnx")
    quantizer = ORTQuantizer.from_pretrained(onnx_dir, file_name="model.onnx")
    qconfig = AutoQuantizationConfig.avx2(is_static=False, per_channel=False)
    quantizer.quantize(save_dir=onnx_dir, quantization_config=qconfig)
    int8 = os.path.join(onnx_dir, "model_quantized.onnx")
    return fp32, int8 if os.path.exists(int8) else None


def export_with_torch(model_dir: str, onnx_dir: str) -> tuple[str, str | None]:
    import torch
    from transformers import AutoModelForTokenClassification, AutoTokenizer

    tokenizer = AutoTokenizer.from_pretrained(model_dir)
    base = AutoModelForTokenClassification.from_pretrained(model_dir).eval()

    class Logits(torch.nn.Module):
        # Newer transformers models take keyword arguments only, so the tracer
        # needs a wrapper that maps positional inputs to names.
        def __init__(self, inner, names):
            super().__init__()
            self.inner = inner
            self.names = names

        def forward(self, *args):
            return self.inner(**dict(zip(self.names, args))).logits

    sample = tokenizer(["Keep", "this", "word"], is_split_into_words=True, return_tensors="pt")
    names = [k for k in ("input_ids", "attention_mask", "token_type_ids") if k in sample]
    model = Logits(base, names).eval()
    axes = {n: {0: "batch", 1: "sequence"} for n in names}
    axes["logits"] = {0: "batch", 1: "sequence"}
    fp32 = os.path.join(onnx_dir, "model.onnx")
    export_kwargs = dict(
        input_names=names,
        output_names=["logits"],
        dynamic_axes=axes,
        opset_version=14,
    )
    try:
        # The classic tracer: the newer dynamo exporter needs onnxscript.
        torch.onnx.export(model, tuple(sample[n] for n in names), fp32, dynamo=False, **export_kwargs)
    except TypeError:
        torch.onnx.export(model, tuple(sample[n] for n in names), fp32, **export_kwargs)
    try:
        from onnxruntime.quantization import QuantType, quantize_dynamic
    except ImportError:
        print("onnxruntime not installed: skipping int8 quantisation")
        return fp32, None
    int8 = os.path.join(onnx_dir, "model_quantized.onnx")
    quantize_dynamic(fp32, int8, weight_type=QuantType.QInt8)
    return fp32, int8


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default=os.path.join(HERE, "out"), help="trained model folder")
    ap.add_argument("--out", default=os.path.join(HERE, "out", "onnx-export"))
    args = ap.parse_args(argv)

    if not os.path.isdir(args.model):
        print(f"no model at {args.model}; train first", file=sys.stderr)
        return 1
    onnx_dir = os.path.join(args.out, "onnx")
    os.makedirs(onnx_dir, exist_ok=True)

    try:
        import optimum.onnxruntime  # noqa: F401

        print("exporting with optimum")
        fp32, int8 = export_with_optimum(args.model, onnx_dir)
    except ImportError:
        print("optimum not available: exporting with torch.onnx")
        fp32, int8 = export_with_torch(args.model, onnx_dir)

    # transformers.js reads config and tokenizer files from the folder above onnx/.
    for name in os.listdir(args.model):
        src = os.path.join(args.model, name)
        if os.path.isfile(src) and name.endswith((".json", ".txt", ".model")):
            shutil.copy2(src, os.path.join(args.out, name))
    for name in os.listdir(onnx_dir):
        if name.endswith(".json"):
            os.replace(os.path.join(onnx_dir, name), os.path.join(args.out, name))

    print(f"\nfp32: {fp32}  {mb(fp32):.1f} MB")
    if int8:
        size = mb(int8)
        print(f"int8: {int8}  {size:.1f} MB")
        if size < BROWSER_LIMIT_MB:
            print(f"int8 model is under ~{BROWSER_LIMIT_MB} MB: comfortable for transformers.js in the browser.")
        else:
            print(
                f"int8 model is over ~{BROWSER_LIMIT_MB} MB: too heavy to download per visit. "
                "Serve it from a Hugging Face Space (or another server) instead, "
                "or retrain from the smaller distilbert-base-cased."
            )
    else:
        print("no quantised model produced; install onnxruntime to quantise.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
