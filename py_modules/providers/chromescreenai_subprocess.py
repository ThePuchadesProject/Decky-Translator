#!/usr/bin/env python3
"""
Subprocess OCR runner for Chrome Screen AI. Loads libchromescreenai.so via
ctypes, with the same JSON-line protocol used by rapidocr_subprocess.py.

  Oneshot: python chromescreenai_subprocess.py <image> <model_dir> <min_conf>
  Worker:  python chromescreenai_subprocess.py --worker
"""

import ctypes
import json
import os
import sys


_WORKER_MODE = '--worker' in sys.argv


# Skia structs PerformOCR reads. Only populated fields matter.
class _SkColorInfo(ctypes.Structure):
    _fields_ = [
        ('fColorSpace', ctypes.c_void_p),
        ('fColorType', ctypes.c_int32),
        ('fAlphaType', ctypes.c_int32),
    ]


class _SkISize(ctypes.Structure):
    _fields_ = [
        ('fWidth', ctypes.c_int32),
        ('fHeight', ctypes.c_int32),
    ]


class _SkImageInfo(ctypes.Structure):
    _fields_ = [
        ('fColorInfo', _SkColorInfo),
        ('fDimensions', _SkISize),
    ]


class _SkPixmap(ctypes.Structure):
    _fields_ = [
        ('fPixels', ctypes.c_void_p),
        ('fRowBytes', ctypes.c_size_t),
        ('fInfo', _SkImageInfo),
    ]


class _SkBitmap(ctypes.Structure):
    _fields_ = [
        ('fPixelRef', ctypes.c_void_p),
        ('fPixmap', _SkPixmap),
        ('fFlags', ctypes.c_uint32),
    ]


# Callback signatures for SetFileContentFunctions.
_SizeCb = ctypes.CFUNCTYPE(ctypes.c_uint32, ctypes.c_char_p)
_ContentCb = ctypes.CFUNCTYPE(None, ctypes.c_char_p, ctypes.c_uint32, ctypes.c_void_p)


class ScreenAIEngine:
    """Wraps libchromescreenai.so and PerformOCR."""

    def __init__(self, model_dir):
        self.model_dir = model_dir

        # Anchor CFUNCTYPE refs on self; GC would dangle the C callbacks.
        @_SizeCb
        def get_size(p):
            try:
                full = os.path.join(self.model_dir, p.decode('utf-8'))
                return os.path.getsize(full) if os.path.exists(full) else 0
            except Exception:
                return 0

        @_ContentCb
        def get_content(p, n, out_ptr):
            try:
                full = os.path.join(self.model_dir, p.decode('utf-8'))
                if not os.path.exists(full):
                    return
                with open(full, 'rb') as f:
                    data = f.read(n)
                ctypes.memmove(out_ptr, data, len(data))
            except Exception:
                pass

        self._size_cb = get_size
        self._content_cb = get_content

        so_path = os.path.join(self.model_dir, 'libchromescreenai.so')
        if not os.path.exists(so_path):
            raise FileNotFoundError(f"libchromescreenai.so not found at {so_path}")

        dll_mode = getattr(os, 'RTLD_LAZY', 1)
        self.lib = ctypes.CDLL(so_path, mode=dll_mode)

        self.lib.SetFileContentFunctions.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        self.lib.SetFileContentFunctions.restype = None
        self.lib.InitOCRUsingCallback.restype = ctypes.c_bool
        self.lib.SetOCRLightMode.argtypes = [ctypes.c_bool]
        self.lib.SetOCRLightMode.restype = None
        self.lib.PerformOCR.argtypes = [
            ctypes.POINTER(_SkBitmap), ctypes.POINTER(ctypes.c_uint32)
        ]
        self.lib.PerformOCR.restype = ctypes.c_void_p
        self.lib.FreeLibraryAllocatedCharArray.argtypes = [ctypes.c_void_p]
        self.lib.FreeLibraryAllocatedCharArray.restype = None
        self.lib.GetMaxImageDimension.restype = ctypes.c_uint32

        self.lib.SetFileContentFunctions(
            ctypes.cast(self._size_cb, ctypes.c_void_p),
            ctypes.cast(self._content_cb, ctypes.c_void_p),
        )

        if not self.lib.InitOCRUsingCallback():
            raise RuntimeError("InitOCRUsingCallback returned False")

        # Light mode is the smaller/faster model; we want full quality.
        self.lib.SetOCRLightMode(False)

        self.max_dim = int(self.lib.GetMaxImageDimension()) or 2048

    def perform(self, rgba_bytes, width, height):
        bitmap = _SkBitmap()
        # Anchor the buffer on self so it isn't GCed during PerformOCR.
        self._buffer_bytes = rgba_bytes
        self._buffer = ctypes.c_char_p(rgba_bytes)
        bitmap.fPixmap.fPixels = ctypes.cast(self._buffer, ctypes.c_void_p)
        bitmap.fPixmap.fRowBytes = width * 4
        bitmap.fPixmap.fInfo.fColorInfo.fColorType = 4   # kRGBA_8888
        bitmap.fPixmap.fInfo.fColorInfo.fAlphaType = 1   # kOpaque
        bitmap.fPixmap.fInfo.fDimensions.fWidth = width
        bitmap.fPixmap.fInfo.fDimensions.fHeight = height

        out_len = ctypes.c_uint32(0)
        try:
            ptr = self.lib.PerformOCR(ctypes.byref(bitmap), ctypes.byref(out_len))
            if not ptr:
                return None
            try:
                data = ctypes.string_at(ptr, out_len.value)
            finally:
                self.lib.FreeLibraryAllocatedCharArray(ptr)
            return data
        finally:
            # Release RGBA frame buffer so worker doesn't retain 4-33 MB between calls
            self._buffer_bytes = None
            self._buffer = None


def _load_image_rgba(image_path, max_dim):
    """Returns (img_rgba, rgba_bytes, w, h, scale_x, scale_y); scale maps back to original."""
    from PIL import Image

    img = Image.open(image_path)
    orig_w, orig_h = img.size

    if max(orig_w, orig_h) > max_dim:
        factor = min(max_dim / orig_w, max_dim / orig_h)
        new_w = max(1, int(orig_w * factor))
        new_h = max(1, int(orig_h * factor))
        img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

    if img.mode != 'RGBA':
        img = img.convert('RGBA')

    w, h = img.size
    scale_x = orig_w / w if w else 1.0
    scale_y = orig_h / h if h else 1.0
    return img, img.tobytes(), w, h, scale_x, scale_y


def _unpack_rgb(val):
    return [(val >> 16) & 0xFF, (val >> 8) & 0xFF, val & 0xFF]


def _sample_region_colors(pixels, img_w, img_h, x0, y0, x1, y1, need_bg, need_fg, existing_bg):
    """Sample median outer-ring background color and highest-contrast foreground color in Python 3.13."""
    bg_color = existing_bg
    text_color = None
    left = max(0, min(img_w - 1, int(x0)))
    top = max(0, min(img_h - 1, int(y0)))
    right = max(0, min(img_w - 1, int(x1)))
    bottom = max(0, min(img_h - 1, int(y1)))
    if right <= left or bottom <= top:
        return bg_color, text_color

    if need_bg:
        ring_r, ring_g, ring_b = [], [], []
        pad = 2
        rx0 = max(0, left - pad)
        rx1 = min(img_w - 1, right + pad)
        ry0 = max(0, top - pad)
        ry1 = min(img_h - 1, bottom + pad)
        step_x = max(1, (rx1 - rx0) // 10)
        step_y = max(1, (ry1 - ry0) // 6)
        for sx in range(rx0, rx1 + 1, step_x):
            for sy in (ry0, ry1):
                p = pixels[sx, sy]
                ring_r.append(p[0]); ring_g.append(p[1]); ring_b.append(p[2])
        for sy in range(ry0 + step_y, ry1, step_y):
            for sx in (rx0, rx1):
                p = pixels[sx, sy]
                ring_r.append(p[0]); ring_g.append(p[1]); ring_b.append(p[2])
        if ring_r:
            mid = len(ring_r) // 2
            bg_color = [sorted(ring_r)[mid], sorted(ring_g)[mid], sorted(ring_b)[mid]]

    if need_fg and bg_color is not None:
        br, bg_c, bb = bg_color
        step_x = max(1, (right - left) // 10)
        step_y = max(1, (bottom - top) // 5)
        cands = []
        for sy in range(top, bottom + 1, step_y):
            for sx in range(left, right + 1, step_x):
                p = pixels[sx, sy]
                dist_sq = (p[0] - br) ** 2 + (p[1] - bg_c) ** 2 + (p[2] - bb) ** 2
                if dist_sq > 2500:
                    cands.append((dist_sq, p[0], p[1], p[2]))
        if cands:
            cands.sort(key=lambda item: item[0], reverse=True)
            top_k = cands[:max(1, len(cands) // 4)]
            n = len(top_k)
            fg_r = sorted(c[1] for c in top_k)[n // 2]
            fg_g = sorted(c[2] for c in top_k)[n // 2]
            fg_b = sorted(c[3] for c in top_k)[n // 2]
            text_color = f"#{fg_r:02x}{fg_g:02x}{fg_b:02x}"

    return bg_color, text_color


def _proto_to_regions(proto_bytes, scale_x, scale_y, min_confidence, img_rgba=None):
    from providers.chromescreenai_protos.chrome_screen_ai_pb2 import VisualAnnotation

    ann = VisualAnnotation()
    ann.ParseFromString(proto_bytes)

    pixels = img_rgba.load() if img_rgba is not None else None
    img_w, img_h = img_rgba.size if img_rgba is not None else (0, 0)

    regions = []
    for line in ann.lines:
        text = (line.utf8_string or "").strip()
        if not text:
            continue
        confidence = float(line.confidence) if line.confidence else 0.0
        if confidence and confidence < min_confidence:
            continue

        bb = line.bounding_box
        x, y, w, h = bb.x, bb.y, bb.width, bb.height
        left = int(round(x * scale_x))
        top = int(round(y * scale_y))
        right = int(round((x + w) * scale_x))
        bottom = int(round((y + h) * scale_y))

        bg_color = None
        text_color = None

        # Always sample real RGBA pixels from the already-loaded screenshot (runs in Python 3.13).
        # Chrome Screen AI's protobuf RGB fields use a non-standard/unreliable bit layout on Linux.
        if pixels is not None:
            bg_color, text_color = _sample_region_colors(
                pixels, img_w, img_h, x, y, x + w, y + h,
                True, True, None
            )

        is_dialog = len(text) > 15 or any(p in text for p in '.?!,:;"')
        region = {
            "text": text,
            "rect": {"left": left, "top": top, "right": right, "bottom": bottom},
            "confidence": confidence,
            "is_dialog": is_dialog,
        }
        para_id = getattr(line, "paragraph_id", None)
        if para_id is not None:
            region["block_id"] = int(para_id)
        if bg_color is not None:
            region["bg_color"] = bg_color
        if text_color is not None:
            region["text_color"] = text_color
        regions.append(region)
    return regions


def run_oneshot(image_path, model_dir, min_confidence):
    debug = []
    try:
        debug.append(f"Python: {sys.version}")
        engine = ScreenAIEngine(model_dir)
        debug.append(f"max_dim: {engine.max_dim}")

        img_rgba, rgba, w, h, sx, sy = _load_image_rgba(image_path, engine.max_dim)
        debug.append(f"image: {w}x{h} (scale {sx:.3f},{sy:.3f})")

        proto = engine.perform(rgba, w, h)
        if proto is None:
            return {"error": "PerformOCR returned null", "regions": [], "debug": debug}

        regions = _proto_to_regions(proto, sx, sy, min_confidence, img_rgba)
        return {"error": None, "regions": regions, "debug": debug}

    except Exception as e:
        import traceback
        debug.append(traceback.format_exc())
        return {"error": str(e), "regions": [], "debug": debug}


def _write_line(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def worker_main():
    """Long-lived worker. Mirrors rapidocr_subprocess.worker_main protocol.

      >>> {"type":"init","model_dir":"...","min_confidence":0.5}
      <<< {"type":"ready","error":null}

      >>> {"type":"recognize","image_path":"/tmp/x.png"}
      <<< {"type":"result","error":null,"regions":[...]}

      >>> {"type":"shutdown"}
    """
    engine = None
    cfg = {"model_dir": "", "min_confidence": 0.5}

    try:
        while True:
            line = sys.stdin.readline()
            if not line:
                break
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError as e:
                _write_line({"type": "result", "error": f"bad json: {e}", "regions": []})
                continue

            mtype = msg.get("type")

            if mtype == "init":
                try:
                    for k in cfg.keys():
                        if k in msg:
                            cfg[k] = msg[k]
                    engine = ScreenAIEngine(cfg["model_dir"])
                    _write_line({"type": "ready", "error": None})
                except Exception as e:
                    import traceback
                    _write_line({
                        "type": "ready",
                        "error": f"{e}\n{traceback.format_exc()}",
                    })

            elif mtype == "recognize":
                try:
                    if engine is None:
                        _write_line({"type": "result", "error": "not initialized", "regions": []})
                        continue
                    image_path = msg.get("image_path", "")
                    if not image_path or not os.path.exists(image_path):
                        _write_line({"type": "result", "error": "image not found", "regions": []})
                        continue

                    img_rgba, rgba, w, h, sx, sy = _load_image_rgba(image_path, engine.max_dim)
                    proto = engine.perform(rgba, w, h)
                    if proto is None:
                        _write_line({"type": "result", "error": "PerformOCR null", "regions": []})
                        continue
                    regions = _proto_to_regions(proto, sx, sy, cfg["min_confidence"], img_rgba)
                    img_rgba.close()
                    _write_line({"type": "result", "error": None, "regions": regions})
                except Exception as e:
                    import traceback
                    _write_line({
                        "type": "result",
                        "error": str(e),
                        "regions": [],
                        "trace": traceback.format_exc(),
                    })

            elif mtype == "shutdown":
                break

            else:
                _write_line({"type": "result", "error": f"unknown type: {mtype}", "regions": []})

    except KeyboardInterrupt:
        pass


def main():
    if _WORKER_MODE:
        worker_main()
        return

    if len(sys.argv) < 4:
        print(json.dumps({
            "error": "Usage: chromescreenai_subprocess.py <image> <model_dir> <min_confidence>",
            "regions": [],
        }))
        sys.exit(1)

    image_path = sys.argv[1]
    model_dir = sys.argv[2]
    min_confidence = float(sys.argv[3])
    print(json.dumps(run_oneshot(image_path, model_dir, min_confidence)))


if __name__ == '__main__':
    main()
